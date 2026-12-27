// The race from the start light to the leaderboard, in a real browser.
// Runs the capture build with its real loop and menus (?proof&live), steps
// the player from checkpoint to checkpoint without waiting on a slow software renderer,
// and answers /race/* with the Worker's own handler on a database in memory.
// Run after npm run capture. A capture build made with SIGNUP=on also checks
// the Get Updates form, answering its requests here; nothing reaches the
// address it posts to.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { race as handler, recount } from '../worker/race.js'
import { community } from '../worker/community.js'
import { encode, decode, RADIUS } from '../src/game/courses/code.js'
import { floors } from '../src/game/courses/course.js'
import { attempts as attempt } from '../worker/attempts.js'
import { rings, facing, version, legs, start, fastest } from '../src/game/routes/course.js'
import { database } from './d1.mjs'
import { live as playing } from '../worker/live.js'
import { fullGame } from '../src/card.js'
import { REACH } from '../src/game/input/cluster.js'
import { every, spoken } from '../src/game/live.js'

const {values:{only,shots:keep,help}}=parseArgs({options:{only:{type:'string'},shots:{type:'boolean'},help:{type:'boolean'}}})
if(help){
  console.log(`Usage: node test/race.mjs [--only desktop,outage,local,touch,gamepad,quiet,courses] [--shots]
Checks the start, a missed checkpoint, leaving the course, the results card, the run sent at the finish, names,
a course made, tried, published and raced (courses),
the record of each attempt (strayed, restarted, finished, hidden and back),
the leaderboard, a board out of reach and back, play without a database, touch
layouts, a gamepad and the count of who is playing.
--shots saves a screenshot at each step to out/shots/race/, to look over by eye; each takes
a while on a software renderer, so a plain run saves one only of a failure. Set CHROME to override Chromium.`)
  process.exit(0)
}
const root=fileURLToPath(new URL('../out/capture',import.meta.url))
assert(existsSync(join(root,'index.html')),'Run npm run capture first')
const shots=fileURLToPath(new URL('../out/shots/race',import.meta.url))
mkdirSync(shots,{recursive:true})
const cache=join(homedir(),'.cache/ms-playwright')
const executablePath=process.env.CHROME||(existsSync(cache)&&readdirSync(cache)
  .filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell')).find(existsSync))||undefined
const browser=await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
const began=performance.now()
const log=(...items)=>console.log(((performance.now()-began)/1000).toFixed(1)+'s',...items)
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css',
  '.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg'}

// One visit to the game. `env` holds the Worker's bindings: none means no database.
// `env.down` set to true makes /race/* unreachable, as during a server restart.
// `subscribe`, when given, answers the Get Updates form's requests as
// {status, body}; without it no request may leave for its address.
async function visit({env={},touch=false,size=[960,540],init,storage={},subscribe}={}){
  const context=await browser.newContext({viewport:{width:size[0],height:size[1]},deviceScaleFactor:1,
    hasTouch:touch,isMobile:touch,serviceWorkers:'block',acceptDownloads:true})
  await context.grantPermissions(['clipboard-read','clipboard-write']).catch(()=>{})
  const page=await context.newPage()
  page.setDefaultTimeout(240000)
  // `asks`: the game's reads of how many are playing, apart from `calls`.
  const errors=[],calls=[],away=[],attempted=[],asks=[]
  page.on('pageerror',e=>errors.push(e.stack||e.message))
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errors.push(m.text())})
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url())
    // The form posts to another origin, or to /subscribe on the game's own
    // when the build sets SIGNUP_URL=/subscribe: either way it ends here.
    if(url.origin!=='http://localhost'||url.pathname==='/subscribe'){
      away.push({method:request.method(),url:url.href,body:request.postData()})
      // The form's POST, answered here when the visit asks for it.
      const cors={'Access-Control-Allow-Origin':'http://localhost','Access-Control-Allow-Headers':'Content-Type',
        'Access-Control-Allow-Methods':'POST'}
      if(subscribe&&request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors})
      if(subscribe&&request.method()==='POST'){
        const {status,body}=subscribe(JSON.parse(request.postData()))
        return route.fulfill({status,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify(body)})
      }
      return route.abort()
    }
    // How many are playing: the Worker's own count on the database, or
    // `env.live` when set, a number to answer with, as on a busy day.
    if(url.pathname==='/play/live'){
      const down=typeof env.down==='function'?env.down(url.pathname):env.down
      if(down){
        asks.push({method:request.method(),path:url.pathname,status:0})
        return route.abort('connectionrefused')
      }
      const response=env.live===undefined?await playing(new Request(url),env.PLAY,Date.now(),null):
        new Response(JSON.stringify({live:env.live,at:Math.floor(Date.now()/1000)}),{headers:{'Content-Type':'application/json'}})
      asks.push({method:request.method(),path:url.pathname,status:response.status})
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
        body:Buffer.from(await response.arrayBuffer())})
    }
    // A race attempt's record, answered by the Worker's own handler.
    if(url.pathname==='/play/attempt'){
      const body=request.postData()??''
      const headers={...request.headers(),'content-length':String(Buffer.byteLength(body))}
      const down=typeof env.down==='function'?env.down(url.pathname):env.down
      const response=await attempt(new Request(url,{method:request.method(),headers,body}),down?undefined:env.PLAY,Date.now())
      attempted.push({status:response.status,type:request.resourceType(),body:JSON.parse(body)})
      return route.fulfill({status:response.status})
    }
    if(url.pathname.startsWith('/race/')||url.pathname.startsWith('/courses/')||url.pathname==='/play'){
      const body=request.postData()
      const headers={...request.headers()}
      if(body!=null)headers['content-length']=String(Buffer.byteLength(body))
      assert.notEqual(url.pathname,'/play','Play counts are not sent from a test')
      const down=typeof env.down==='function'?env.down(url.pathname):env.down
      if(down){
        calls.push({method:request.method(),path:url.pathname,status:0,body:body&&JSON.parse(body)})
        return route.abort('connectionrefused')
      }
      const response=await (url.pathname.startsWith('/courses/')?community:handler)(new Request(url,{method:request.method(),headers,body:body??undefined}),env,Date.now())
      calls.push({method:request.method(),path:url.pathname,status:response.status,body:body&&JSON.parse(body)})
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
        body:Buffer.from(await response.arrayBuffer())})
    }
    const path=resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname)
    if(!path.startsWith(root+'/')||!existsSync(path))return route.abort()
    return route.fulfill({path,contentType:types[extname(path)]||'application/octet-stream'})
  })
  await page.addInitScript(entries=>{
    for(const [key,value] of entries)if(localStorage.getItem(key)===null)localStorage.setItem(key,value)
  },Object.entries(storage))
  if(init)await page.addInitScript(init)
  await page.goto('http://localhost/?proof&live')
  await page.waitForFunction(()=>window.study)
  await page.locator('.ink-controls').waitFor()
  const frames=n=>page.evaluate(n=>new Promise(done=>{
    let i=0
    const next=()=>++i>=n?done():requestAnimationFrame(next)
    requestAnimationFrame(next)
  }),n)
  const peek=()=>page.evaluate(()=>{
    const r=study.draw({steps:0,blind:true})
    return {race:r.race,mark:r.mark,t:r.t,position:r.position}
  })
  const warp=(position,velocity=[0,0,0])=>page.evaluate(f=>study.draw(f),{steps:1,blind:true,warp:position,velocity})
  const rest=seconds=>page.evaluate(n=>{study.draw({steps:n,blind:true})},Math.round(seconds*60))
  // Each ring is flown through its middle along its facing; a column is
  // entered from outside, well above the street.
  // The finish is a landing on its roof.
  // A sphere is entered at its centre, the body's middle a metre above the feet.
  const gates=rings.map(([x,y,z,r,kind],i)=>({x,y:kind==='ring'||kind==='sphere'?y-1:kind==='finish'?y+.5:y+60,z,o:r+10,n:facing(i),land:kind==='finish'}))
  // Fly rings `from` to `to`: each leg takes the fastest the server allows
  // for it plus `pace` seconds of game time.
  const leg=(i,pace)=>Math.round((fastest[i]/100+pace)*60)
  function fly(from,to,pace){
    return page.evaluate(({gates,from,to,ticks})=>{
      for(let i=from;i<=to;i++){
        const {x,y,z,o,n:[nx,nz],land}=gates[i],velocity=[nx*3,0,nz*3]
        // Wait out the leg just past the last gate: a free fall from a low
        // sphere would land Rook in the river, where a warp keeps him swimming.
        if(i>from){
          const {x,y,z,n:[nx,nz]}=gates[i-1]
          for(let k=0;k<ticks[i]-2;k++)study.draw({steps:1,blind:true,warp:[x+nx*2,y,z+nz*2],velocity:[0,0,0]})
        }
        if(land){study.draw({steps:40,blind:true,warp:[x,y,z],velocity:[0,0,0]});continue}
        study.draw({steps:1,blind:true,warp:[x-nx*o,y,z-nz*o],velocity})
        study.draw({steps:1,blind:true,warp:[x+nx*2,y,z+nz*2],velocity})
      }
    },{gates,from,to,ticks:rings.map((_,i)=>leg(i,pace))})
  }
  const through=i=>fly(i,i,1)
  // Step off the summit roof towards the first column: the clock starts.
  const leave=()=>warp([start.x+8,start.y-5,start.z+24],[1,0,3])
  // A whole run (no faster than the server's plausible pace), then the pause that lets the finish play before the card.
  async function run(pace=1.9){
    if((await peek()).race!=='run'){
      // The real loop arms the run on its first step on the roof.
      await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
      await leave()
      // Let the real loop see the start, as it would between two frames.
      await frames(2)
      await rest(leg(0,pace)/60)
    }
    await fly((await peek()).mark,rings.length-1,pace)
    assert.equal((await peek()).race,'done')
    await rest(1.5)
    await page.locator('article.race .results').waitFor()
    await page.waitForFunction(()=>document.querySelector('dialog').open)
    // The card takes no key or save in its first moments, so that one held
    // over the finish does nothing: as a player would, wait them out.
    await page.waitForTimeout(500)
  }
  const shot=async name=>{
    if(!keep)return
    await frames(2)
    await page.screenshot({path:join(shots,name+'.png')})
  }
  const hud=q=>page.locator('.ink-route '+q)
  // The HUD is drawn by the game's own loop, a frame or more after a step.
  const shows=(q,pattern)=>page.waitForFunction(([q,source])=>
    new RegExp(source).test(document.querySelector('.ink-route '+q)?.textContent||''),[q,pattern.source])
  const card=q=>page.locator('article.race '+q)
  // How much of the corner map is a checkpoint's colour.
  const marks=()=>hud('.map').evaluate(map=>{
    const d=map.getContext('2d').getImageData(0,0,map.width,map.height).data
    let n=0
    for(let i=0;i<d.length;i+=4)if(Math.abs(d[i]-71)<14&&Math.abs(d[i+1]-216)<14&&Math.abs(d[i+2]-199)<14&&d[i+3]>200)n++
    return n
  })
  // Two boxes on screen that share no point.
  const apart=(a,b)=>a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y
  async function inView(locator,what){
    const box=await locator.boundingBox(),{width,height}=page.viewportSize()
    assert(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+.5&&box.y+box.height<=height+.5,
      what+' is outside the screen: '+JSON.stringify(box))
    return box
  }
  async function done(){
    assert.deepEqual(errors,[])
    if(!subscribe)assert.deepEqual(away.filter(r=>r.method!=='GET'),[],'Nothing is posted away from the game')
    await context.close()
  }
  // Wait for the page to have sent `n` attempt records.
  const sentAttempts=async n=>{
    for(let i=0;i<400&&attempted.length<n;i++)await page.waitForTimeout(50)
    await page.waitForTimeout(100)
    assert.equal(attempted.length,n,'Attempt records: '+JSON.stringify(attempted.map(a=>a.body.end)))
    if(attempted.at(-1).status!==204)console.error('Refused attempt record:',JSON.stringify(attempted.at(-1).body))
    return attempted.at(-1)
  }
  // The page as if put out of sight, and back.
  const hide=hidden=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden})
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'})
    document.dispatchEvent(new Event('visibilitychange'))
  },hidden)
  current={page,errors,calls}
  return {page,context,calls,asks,away,errors,attempted,sentAttempts,hide,frames,peek,warp,rest,through,leave,fly,run,shot,hud,shows,card,inView,marks,apart,done}
}

// The visit under test, to explain a failure.
let current
const posts=(calls,path)=>calls.filter(c=>c.method==='POST'&&c.path===path)

// `n` browsers that have each started a race, and `roamed` that only
// roamed, as play counts would hold them, then the Worker's scheduled
// recount.
async function raced(db,sql,n,roamed=1){
  // The recount reads the real clock, so the sessions are from today.
  const today=new Date().toISOString().slice(0,10)
  sql.exec(`WITH RECURSIVE k(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM k WHERE i<${n+roamed-1})
    INSERT INTO play_sessions SELECT 's'||i,'p'||i,'${today}',0,0,'touch',1,0,60000,0,0,0,0,0,0,
      CASE WHEN i<${n} THEN 1 ELSE 0 END,0,0,0,0,0,0,0,0,0,'rook','dusk','white' FROM k`)
  assert.deepEqual(await recount(db),{racers:n,players:n+roamed})
}

async function desktop(){
  const {db,sql}=database()
  // Three earlier players today, so a rank means something, and a faster
  // one from days ago, on the all-time board only: the board the game shows.
  const now=Math.floor(Date.now()/1000),today=new Date().toISOString().slice(0,10)
  const seed=(board,id,name,time,at=now)=>sql.prepare(`INSERT INTO race_times (route,board,player_id,name,time_cs,splits,input_type,run,set_at,changed_at)
      VALUES (?,?,?,?,?,'[]','keyboard','seed',?,?)`).run(version,board,id,name,time,at,at)
  for(const board of [today,'all'])['Wren',1200,'Kite',7000,'Finch',12000].forEach((v,i,a)=>{
    if(i%2)return
    seed(board,'seed-'+i,v,a[i+1])
  })
  const earlier=now-3*86400
  seed('all','seed-swift','Swift',900,earlier)
  const dated=at=>new Date(at*1000).toLocaleDateString('en',{day:'numeric',month:'short',timeZone:'UTC'})
  const game=await visit({env:{PLAY:db}})
  const {page,calls,peek,warp,rest,through,leave,run,shot,hud,shows,card,frames,marks,attempted,sentAttempts,inView}=game
  const key=k=>page.keyboard.press(k)
  const kept=()=>sql.prepare('SELECT * FROM race_attempts ORDER BY received_at,end_reason').all()

  // On the summit the first ring is lit, with one line of help and no clock.
  assert.deepEqual((await peek()).position.map(Math.round),[start.x,start.y,start.z])
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await hud('.hint').waitFor()
  assert.match(await hud('.hint').textContent(),/\w/)
  assert(await hud('.watch').isHidden(),'Clock shown in free roam')
  // No record line on the summit.
  assert.equal(await page.locator('.ink-today').count(),0)
  await shot('spawn')
  assert.equal(posts(calls,'/race/start').length,0)
  await page.locator('dialog [data-do="board"]').waitFor({state:'attached'})

  // Hopping on the roof starts nothing. Leaving it starts the clock: no key,
  // no countdown.
  await page.keyboard.press('Space')
  await rest(1.2)
  assert.equal((await peek()).race,'ready')
  await leave()
  await rest(.1)
  assert.deepEqual([(await peek()).race,(await peek()).mark],['run',0])
  await hud('.watch').waitFor()
  await shows('.total',new RegExp('^0 / '+rings.length+'$'))
  // The title card goes with the first move, and fades out.
  assert(await page.evaluate(()=>document.querySelector('.ink-route .hint').hidden))
  await hud('.hint').waitFor({state:'hidden'})
  await rest(.5)
  await page.waitForFunction(()=>document.querySelector('.ink-route time').textContent!=='0:00.00')
  // Nothing about the run is sent while it is flown.
  assert.equal(calls.filter(c=>c.method==='POST').length,0)
  await shot('started')
  await rest(.9)
  await through(0)
  assert.equal((await peek()).mark,1)
  // A first run has no best to compare with: one clock only.
  assert(await hud('.split').isHidden(),'Split shown without a best run')
  // Each leg takes at least the time the course allows, as a real one does.
  await rest(fastest[1]/100)
  await through(1)
  assert.equal((await peek()).mark,2)

  // Fly past the next checkpoint outside it — a ring outside its rim, a
  // sphere gone by across the way in — in steps a body could cover in a
  // tick: the miss is called at once.
  const [x,ry,z,r]=rings[2],[nx,nz]=facing(2),wide=r+12
  await warp([x-nx*20-nz*wide,ry,z-nz*20+nx*wide],[nx*3,0,nz*3])
  for(let d=-18;d<=24;d+=2)
    await warp([x+nx*d-nz*wide,ry,z+nz*d+nx*wide],[nx*3,0,nz*3])
  await shows('.note',/^Missed: turn back$/)
  assert.equal((await peek()).mark,2)
  // The arrow at the edge gives the way back and the distance.
  const y=150
  await warp([x+70,y,z+60],[0,0,10])
  await hud('.tip').waitFor()
  await shows('.range',/^\d+ m$/)
  assert.equal((await peek()).mark,2)
  await shot('arrow')
  await rest(fastest[2]/100)
  await through(2)
  assert.equal((await peek()).mark,3)
  log('Start by the light, splits, a missed checkpoint and the arrow passed')

  // Leave the course, far from the next checkpoint at a point still in the
  // city (the course point farthest from it): free roam returns and the route fades.
  const next=rings[3],gone=rings.reduce((a,b)=>Math.hypot(b[0]-next[0],b[2]-next[2])>Math.hypot(a[0]-next[0],a[2]-next[2])?b:a)
  await warp([gone[0],y,gone[2]])
  await rest(1)
  assert.equal((await peek()).race,'run')
  await rest(2.6)
  assert.equal((await peek()).race,'left')
  await page.waitForFunction(()=>document.querySelector('.ink-route .note').textContent==='Free roam')
  await rest(2.7)
  assert.equal((await peek()).race,'idle')
  await hud('.watch').waitFor({state:'hidden'})
  // The corner map stays: free roam keeps it however it was reached, here
  // a run called off, with the city alone on it and no badge for the mode.
  assert(await hud('.map').isVisible(),'The map went with the run called off')
  await page.waitForFunction(()=>!document.querySelector('.ink-route .map').hidden)
  assert.equal(await marks(),0,'The course is still drawn on the map after the run was called off')
  assert.equal(await page.locator('.ink-route .mode').count(),0,'A mode badge is in the corner')
  log('Leaving the course returned to free roam, the map kept')
  // The attempt is recorded as the race calls it off: three checkpoints, then
  // strayed. Only its splits, how it ended and the look it was run in (Rook,
  // in his own outfit, with the blue rope), under this browser's IDs.
  const strayed=await sentAttempts(1)
  assert.equal(strayed.status,204)
  assert.equal(strayed.type,'fetch')
  assert.deepEqual(Object.keys(strayed.body).sort(),['assist','attempt','breaks','course','elapsed_cs','end','input',
    'missed','number','outfit','person','physics','player','revision','rope','session','splits','tier','version','veteran'])
  assert.deepEqual([strayed.body.person,strayed.body.outfit,strayed.body.rope],['rook','tide','blue'])
  assert.deepEqual([strayed.body.end,strayed.body.splits.length,strayed.body.number,strayed.body.input,strayed.body.veteran,
    strayed.body.course,strayed.body.revision],['strayed',3,1,'keyboard',0,version,1])
  assert(strayed.body.elapsed_cs-strayed.body.splits[2]>=350,'Strayed only after the stray time')
  assert.equal(strayed.body.player,await page.evaluate(()=>JSON.parse(localStorage.getItem('swing-browser')).id))
  assert.deepEqual(kept().map(r=>[r.end_reason,r.rings]),[['strayed',3]])

  // R from the summit's free roam sends nothing more. Away again, and R
  // during the run: a restart after one checkpoint. The camera assist is on
  // for that run, from the pause menu, and its record says so.
  const assist=async()=>{
    await key('Escape')
    await page.locator('dialog[open] [data-do="toggleAssist"]').click()
    await key('Escape')
    await page.waitForFunction(()=>!document.querySelector('dialog').open)
  }
  await assist()
  await key('r')
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await leave()
  await frames(2)
  await rest(.9)
  await through(0)
  await rest(1)
  assert.equal(attempted.length,1)
  await key('r')
  const restarted=await sentAttempts(2)
  assert.deepEqual([restarted.status,restarted.body.end,restarted.body.splits.length,restarted.body.number],[204,'restart',1,2])
  assert.deepEqual([strayed.body.assist,restarted.body.assist],[0,1])
  await assist()
  assert.notEqual(restarted.body.attempt,strayed.body.attempt)
  assert.equal(restarted.body.session,strayed.body.session)
  log('An attempt record for leaving the course and for a restart')

  // R puts the player back on the summit, facing the start. Then a whole run.
  await page.waitForFunction(y=>Math.round(study.draw({steps:0,blind:true}).position[1])===y,start.y)
  assert.equal(calls.filter(c=>c.method==='POST').length,0)
  await run()
  await page.waitForFunction(()=>document.querySelector('dialog').open)
  // The heading, and under it in small type the city and its course.
  assert.equal(await card('h2').first().evaluate(h=>h.firstChild.textContent),'Finish')
  assert.equal(await card('h2 .where').first().textContent(),'Sunset City  ·  Summit Run')
  const clock=await card('.clock time').textContent()
  assert.match(clock,/^\d:[0-5]\d\.\d\d$/)
  assert.equal(await card('.versus').textContent(),'First finish')
  // The run goes on the board at once, with no input, under a name picked
  // for a first run, and the name is kept for the next.
  await card('.place.rank').waitFor()
  assert.equal(await card('.place').textContent(),'#3 all time')
  const suggested=await card('.who b').textContent()
  assert.match(suggested,/^[A-Z][a-z]+[A-Z][a-z]+$/)
  assert.equal(posts(calls,'/race/start').length,1)
  const sent=posts(calls,'/race/submit')
  assert.equal(sent.length,1)
  assert.deepEqual(Object.keys(sent[0].body).sort(),['id','input','name','physics','route','splits','token','v'])
  assert.equal(sent[0].body.name,suggested)
  assert.equal(sent[0].body.splits.length,rings.length)
  // The finish sends its attempt record too, with the same splits as the board.
  const finished=await sentAttempts(3)
  assert.deepEqual([finished.status,finished.body.end,finished.body.number,finished.body.veteran],[204,'finish',3,0])
  assert.deepEqual(finished.body.splits,sent[0].body.splits)
  assert.equal(finished.body.elapsed_cs,sent[0].body.splits.at(-1))
  assert.deepEqual(kept().filter(r=>r.end_reason==='finish').map(r=>[r.rings,r.time_cs,r.since_ring_cs]),
    [[rings.length,sent[0].body.splits.at(-1),0]])
  const mine=sql.prepare("SELECT * FROM race_times WHERE name=? ORDER BY board").all(suggested)
  assert.deepEqual(mine.map(r=>r.board),[today,'all'])
  assert.notEqual(mine[0].player_id,sent[0].body.id)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('swing-racer')).name),suggested)
  // Five rows of the board around the run, the player's own lit. Nothing
  // else: no name form, Submit, full list, splits or share.
  await page.waitForFunction(()=>document.querySelectorAll('article.race .slice li').length===5)
  assert.deepEqual(await card('.slice .name').allTextContents(),['Swift','Wren',suggested,'Kite','Finch'])
  assert.equal(await card('.slice li.own .time').textContent(),clock)
  assert.equal(await card('.slice li.own .rank').textContent(),'3')
  for(const q of ['.send','.entry','.ranks','.legs','.ticks','.share','.sheet','.standings'])assert.equal(await card(q).count(),0,q+' on the card')
  // The focus starts on Retry, so Enter retries.
  assert(await card('.again').evaluate(e=>e===document.activeElement),'Retry should hold the focus')
  await shot('card')
  // The results stand in the middle of the screen: the move to make is the player's.
  const middle=await page.locator('dialog').evaluate(d=>{const r=d.getBoundingClientRect();return r.left+r.width/2-innerWidth/2})
  assert(Math.abs(middle)<=1,`The results are ${middle}px off the middle`)
  // On a wider screen the stub stands beside the results, never over Retry
  // and Free roam; upright, it is under them, and with no room for both the
  // card scrolls.
  await page.setViewportSize({width:1280,height:720})
  await frames(4)
  let [foot,stub]=await page.evaluate(()=>['.results footer','.race>.stub'].map(q=>document.querySelector(q).getBoundingClientRect().toJSON()))
  assert(stub.height>0&&foot.right<=stub.left+1&&stub.top<=foot.top,`The stub is not beside the results ${JSON.stringify([foot,stub])}`)
  assert(await card('.stub .credit a.server').isVisible(),'The links are not in the stub')
  await page.setViewportSize({width:440,height:860})
  await frames(4)
  ;[foot,stub]=await page.evaluate(()=>['.results footer','.race>.stub'].map(q=>document.querySelector(q).getBoundingClientRect().toJSON()))
  assert(stub.height>0&&foot.bottom<=stub.top+1,`The stub covers the results' buttons ${JSON.stringify([foot,stub])}`)
  await page.setViewportSize({width:960,height:540})
  await frames(4)

  // Change the name in place. Only the allowed characters stay, bad names
  // are turned away, and the old name stays.
  const field=card('#race-name')
  await card('.who .change').click()
  assert(await field.evaluate(e=>e===document.activeElement),'The name field should take the focus')
  assert.equal(await field.inputValue(),suggested)
  await field.fill('')
  await field.pressSequentially('<b>Zoë</b>!')
  assert.equal(await field.inputValue(),'bZoeb')
  await field.fill('ab')
  await field.press('Enter')
  await card('.say.bad').waitFor()
  assert.match(await card('.say').textContent(),/at least 3/)
  await field.fill('www site')
  await field.press('Enter')
  assert.match(await card('.say').textContent(),/No links/)
  // A word from the list is refused as it is typed, and nothing is sent.
  const turn=t=>t.replace(/[a-z]/gi,c=>{const a=c<'a'?65:97;return String.fromCharCode((c.charCodeAt(0)-a+13)%26+a)})
  await field.fill(turn('Ovt Fuvg'))
  await field.press('Enter')
  assert.equal(await card('.say').textContent(),'Pick another name.')
  assert.equal(posts(calls,'/race/name').length,0)
  // A name only the board refuses is said so, and the old name stays.
  sql.prepare("INSERT INTO race_bans (entry) VALUES ('mallory')").run()
  await field.fill('Mallory')
  await field.press('Enter')
  await page.waitForFunction(()=>!document.querySelector('article.race .who.busy')&&
    document.querySelector('article.race .say').textContent==='Pick another name.')
  assert.equal(posts(calls,'/race/name').length,1)
  assert.equal(await card('.who b').textContent(),suggested)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times WHERE name=?").get(suggested).n,2)
  // Keys typed into the field do not reach the game: R types, and Escape
  // leaves the name as it was with the card still open.
  await field.fill('')
  await field.pressSequentially('Rook <i>')
  assert.equal(await field.inputValue(),'Rook i')
  await field.press('Escape')
  assert(await page.evaluate(()=>document.querySelector('dialog').open),'Escape in the name field closed the card')
  assert(await field.isHidden())
  assert.equal(await card('.who b').textContent(),suggested)
  assert.equal((await peek()).race,'done')
  // A new name: the board's entries take it, a few seconds after the run if need be.
  await card('.who .change').click()
  await field.fill('Rook One')
  await field.press('Enter')
  await page.waitForFunction(()=>document.querySelector('article.race .who b').textContent==='Rook One'&&
    document.querySelector('article.race #race-name').hidden)
  assert.equal(await card('.say').textContent(),'')
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times WHERE name='Rook One'").get().n,2)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times WHERE name=?").get(suggested).n,0)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('swing-racer')).name),'Rook One')
  await page.waitForFunction(()=>document.querySelector('article.race .slice li.own .name')?.textContent==='Rook One')
  assert.deepEqual(await card('.slice .name').allTextContents(),['Swift','Wren','Rook One','Kite','Finch'])
  assert.equal(await card('.place').textContent(),'#3 all time')
  // No count beside the rank: the card says only where the run stands.
  assert.equal(await card('.standing .of').count(),0)
  // One submit for the run; nothing more was sent for it.
  assert.equal(posts(calls,'/race/submit').length,1)
  await shot('card-sent')
  log('Results card: sent at once, the slice, name rules and Change passed:',clock)

  // The leaderboard, from the Board button on the card.
  await card('.trophy').click()
  await card('.board li.own').first().waitFor()
  assert.deepEqual(await card('.board .list li').evaluateAll(rows=>rows.map(r=>r.innerText.replace(/\s+/g,' '))),
    ['1 Swift 0:09.00 '+dated(earlier),...['Wren 0:12.00','Rook One '+clock,'Kite 1:10.00','Finch 2:00.00']
      .map((r,i)=>i+2+' '+r+' '+dated(now))])
  assert.match(await card('.board .list li.own').innerText(),/^3\s+Rook One/)
  // How many names the board holds, above the list, and nothing counted yet
  // at the top.
  assert.equal(await card('.board .count').textContent(),'5 players')
  assert(await card('.board .everyone').isHidden(),'A total showed with none stored')
  assert.equal(await card('.rename b').textContent(),'Rook One')
  // The board of the course raced: no tabs, its name over the rows, and the
  // list takes the focus.
  assert.equal(await card('.board [role="tab"]').count(),0)
  assert.match(await card('.board .course').textContent(),/^Sunset City  ·  ./)
  assert.equal(await card('.list').getAttribute('role'),'region')
  assert(await card('.list').evaluate(e=>e===document.activeElement),'The list should hold the focus')
  await shot('board')
  // Every player, raced or not, in either city, at the top over the
  // course, once the Worker has counted them. The board's own line still
  // counts only its names.
  await raced(db,sql,17573,2771)
  await card('.back').click()
  await card('.trophy').click()
  await page.waitForFunction(()=>document.querySelector('article.race .board .everyone').textContent==='20,344 total players')
  assert.equal(await card('.board .count').textContent(),'5 players')
  assert(await card('.board .everyone').evaluate(e=>{
    const over=document.querySelector('article.race .board .over')
    return !!(e.compareDocumentPosition(over)&Node.DOCUMENT_POSITION_FOLLOWING)&&e.getBoundingClientRect().bottom<=over.getBoundingClientRect().top
  }),'The total is not over the course')
  assert.equal(await card('.board .everyone').evaluate(e=>getComputedStyle(e).textTransform),'uppercase')
  assert.doesNotMatch(await card('.board').innerText(),/\bof [\d,]+/i)
  await shot('board-racers')
  // Names are text. Markup in a stored name is shown, not run.
  sql.prepare("UPDATE race_times SET name='<img src=x>' WHERE name='Kite'").run()
  await card('.back').click()
  await card('.trophy').click()
  await page.waitForFunction(()=>[...document.querySelectorAll('article.race .board .name')].some(n=>n.textContent==='<img src=x>'))
  assert.equal(await card('.board img').count(),0)
  // Keyboard: the list takes focus and scrolls, Shift+Tab reaches every control.
  await card('.list').focus()
  await page.keyboard.press('Shift+Tab')
  assert(await page.evaluate(()=>document.activeElement.closest('article.race')!==null))
  // Tab closes the board to the results it came from, and opens it again.
  await page.keyboard.press('Tab')
  await card('.results').waitFor()
  await page.keyboard.press('Tab')
  await card('.board').waitFor()
  // Change the name from here too.
  await card('.board .change').click()
  await card('.rename input').fill('Rook Two')
  await page.waitForTimeout(8200)
  await card('.rename input').press('Enter')
  await page.waitForFunction(()=>document.querySelector('article.race .rename b').textContent==='Rook Two')
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times WHERE name='Rook Two'").get().n,2)
  await card('.back').click()
  await card('.results').waitFor()
  assert.equal(await card('.who b').textContent(),'Rook Two')
  log('Leaderboard, own row, text-only names and rename passed')

  // Retry from the card. The second finish goes on the board under the kept name.
  // The board answers "busy" to a run sent within moments of a rename, and the
  // game sends it again: count the runs it accepted.
  const stored=()=>posts(calls,'/race/submit').filter(c=>c.status===200)
  await card('[data-do="reset"]').click()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  assert.equal(Math.round((await peek()).position[1]),start.y)
  assert.equal((await peek()).mark,0)
  await run(1.8)
  const second=await card('.clock time').textContent()
  assert(second<clock,'The second run should be faster: '+second+' after '+clock)
  assert.equal(await card('.versus').textContent(),'New best')
  assert.equal(await card('.who b').textContent(),'Rook Two')
  await card('.place.rank').waitFor()
  assert.equal(stored().length,2)
  assert.equal(stored()[1].body.id,sent[0].body.id)
  assert.equal(stored()[1].body.name,'Rook Two')
  assert.deepEqual(sql.prepare("SELECT board,time_cs FROM race_times WHERE name='Rook Two' ORDER BY board").all()
    .map(r=>r.time_cs),Array(2).fill(stored()[1].body.splits.at(-1)))
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times").get().n,9)
  // Retry from the card is a new attempt, by a browser that has finished before.
  const again=await sentAttempts(4)
  assert.deepEqual([again.body.end,again.body.number,again.body.veteran],['finish',4,1])
  log('Second finish sent at once under the kept name, and replaced the entry:',second)

  // A slower run goes on too, and the board keeps the best. R retries from the card.
  await key('r')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await run(2.2)
  assert.match(await card('.versus').textContent(),/^Best \d:[0-5]\d\.\d\d$/)
  await card('.place.rank').waitFor()
  assert.equal(await card('.place').textContent(),'#3 all time')
  // Counted since: still no count beside the rank, and the card still fits
  // a desktop window.
  assert.equal(await card('.standing .of').count(),0)
  assert.doesNotMatch(await card('.results').innerText(),/out of/i)
  for(const q of ['.standing .place','.who .change','.again','.roam'])await inView(card(q),'960x540 card '+q)
  assert(await page.evaluate(()=>{const a=document.querySelector('article.race');return a.scrollHeight<=a.clientHeight+1}),
    'The results card scrolls at 960x540')
  // Its stub whole beside it: Get Updates, where the build has it, and the four links.
  const stubbed=['.stub .credit a.source','.stub .credit a.server','.stub .credit a.renderboy','.stub .credit a.author']
  if(await card('.stub .news').count())stubbed.push('#signup-results','.stub .signup button')
  for(const q of stubbed)await inView(card(q),'960x540 card '+q)
  assert.equal(stored().length,3)
  assert.equal(sql.prepare("SELECT time_cs FROM race_times WHERE name='Rook Two' AND board='all'").get().time_cs,
    stored()[1].body.splits.at(-1))
  // Escape is Free roam: the card closes, the clock clears, and the player
  // stays at the finish with no run armed.
  await key('Escape')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  assert.equal((await peek()).race,'idle')
  // The clock clears with the next frame painted.
  await hud('.watch').waitFor({state:'hidden'})
  await rest(1)
  const {race:roaming,position:[rx,,rz]}=await peek(),finish=rings.at(-1)
  assert.equal(roaming,'idle')
  assert(Math.hypot(rx-finish[0],rz-finish[2])<finish[3]+10,'Free roam left the finish')
  // Free roam has no course until a restart: through the first sphere's
  // place nothing starts, F turns nothing, and there is no marker or clock.
  // The corner map shows the city alone, with no checkpoint on it.
  await through(0)
  await key('f')
  await rest(.5)
  assert.deepEqual([(await peek()).race,(await peek()).mark],['idle',0])
  for(const q of ['.tip','.watch'])assert(await hud(q).isHidden(),q+' shown in free roam')
  assert(await hud('.map').isVisible(),'No map in free roam')
  await frames(2)
  assert.equal(await marks(),0,'A checkpoint on the free-roam map')
  // The pause menu's six tiles, alike, three to a row: Account,
  // Multiplayer, the Leaderboard; Map, Controls, Restart.
  await key('Escape')
  await page.locator('dialog[open]').waitFor()
  const race=page.locator('dialog .actions [data-do="reset"]'),leaders=page.locator('dialog .actions [data-do="board"]')
  const tiles=await page.locator('dialog .actions:not(.make)>button:not([hidden])').evaluateAll(l=>l.map(b=>{
    const r=b.getBoundingClientRect();return {name:b.dataset.panel||b.dataset.do,x:r.x,y:r.y,width:r.width,height:r.height}}))
  assert.deepEqual(tiles.map(t=>t.name),['entry','crowd','board','map','controls','reset'])
  for(const [i,t] of tiles.entries()){
    assert(Math.abs(t.width-tiles[0].width)<2&&Math.abs(t.height-tiles[0].height)<2,'The tiles are not alike '+JSON.stringify(tiles))
    assert(Math.abs(t.y-tiles[i<3?0:3].y)<4&&(i%3===0||t.x>=tiles[i-1].x+tiles[i-1].width),'The tiles are not three to a row '+JSON.stringify(tiles))
  }
  await shot('menu')
  await leaders.click()
  await card('.board li.own').first().waitFor()
  await card('.back').click()
  await race.waitFor()
  await race.click()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  assert.equal(Math.round((await peek()).position[1]),start.y)
  // Restart arms the course again, as a fresh load does.
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  assert.equal((await peek()).mark,0)
  await hud('.tip').waitFor()
  await rest(.3)
  await frames(2)
  assert(await marks()>20,'No checkpoint on the map once the course is armed again')
  // A middle click on the game faces the checkpoint, as F does, and is
  // neither the start of a look nor the browser's own middle click.
  const yaw=()=>page.evaluate(()=>study.draw({steps:0,blind:true}).yaw)
  const angle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
  // From the same view turned well away, each press turns it to face the checkpoint.
  const from=await yaw()+2.2
  const turned=async press=>{
    await page.evaluate(y=>{study.game.lens.yaw=y},from)
    await press()
    await rest(1)
    return yaw()
  }
  const byKey=await turned(()=>key('f'))
  await page.evaluate(()=>addEventListener('mousedown',e=>{if(e.button===1)window.middle=e.defaultPrevented}))
  const box=await page.locator('canvas.play-surface').boundingBox()
  const byClick=await turned(async()=>{
    await page.mouse.move(box.x+box.width*.3,box.y+box.height*.4)
    await page.mouse.down({button:'middle'})
    assert(!await page.locator('canvas.play-surface.looking').count(),'A middle click started a look')
    await page.mouse.move(box.x+box.width*.5,box.y+box.height*.4)
    await page.mouse.up({button:'middle'})
  })
  assert(Math.abs(angle(byKey,from))>.5,'F turned the view by '+angle(byKey,from))
  assert(Math.abs(angle(byClick,byKey))<.15,`A middle click faced ${byClick}, F ${byKey}, from ${from}`)
  assert.equal(await page.evaluate(()=>window.middle),true,'The browser kept its own middle click')
  assert.equal(await page.evaluate(()=>!!document.pointerLockElement),false)
  // One record for each attempt, five in all: the free roam after the third
  // finish and the Restart from the menu sent nothing.
  await sentAttempts(5)
  assert.deepEqual(attempted.map(a=>a.body.end),['strayed','restart','finish','finish','finish'])
  assert.equal(new Set(attempted.map(a=>a.body.attempt)).size,5)
  assert.deepEqual(kept().map(r=>r.end_reason).sort(),['finish','finish','finish','restart','strayed'])
  await game.done()
  log('Slower run, Escape to a free roam with no course, Restart from the menu and a middle click to face the checkpoint passed')
}

// The board out of reach when the page loads and when a run ends, as during
// a server restart. The card says so quietly and keeps the run, which goes
// on the board by itself once the board is back, with a ticket from before
// the restart replaced. Restart from the card keeps an unsent run for later.
async function outage(){
  const env={PLAY:database().db,down:true,live:187}
  const game=await visit({env})
  const {page,run,card,calls,shot,peek}=game
  const key=k=>page.keyboard.press(k)
  const says=pattern=>page.waitForFunction(source=>new RegExp(source).test(document.querySelector('article.race .say').textContent),pattern.source)
  const kept=/^Couldn’t reach the leaderboard\. Your time is kept and goes on the board when it’s back\.$/
  const ranked=()=>page.waitForFunction(()=>document.querySelector('article.race .place.rank'),null,{timeout:60000})
  const leaders=page.locator('dialog [data-do="board"]')
  // The first read failed: the menu still offers the board, and opening the
  // menu looks again.
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await page.waitForFunction(()=>document.querySelector('dialog [data-do="board"]').hidden===false)
  // Nor can the count of who is playing be had: the pill reads Multiplayer,
  // with no number, still a way to the Multiplayer panel.
  for(let i=0;i<100&&!game.asks.length;i++)await page.waitForTimeout(100)
  assert(game.asks.some(c=>c.status===0))
  await page.locator('.ink-live.on:not(.counted)').waitFor()
  assert(await page.locator('.ink-live .n').isHidden(),'A count shown while it cannot be had')
  assert.equal(await page.locator('.ink-live .name').textContent(),'Multiplayer')
  assert.equal(await page.locator('.ink-live').getAttribute('aria-label'),'Open multiplayer')
  env.down=false
  await key('Escape')
  await page.locator('dialog[open]').waitFor()
  assert(await leaders.isVisible())
  for(let i=0;i<100&&!calls.some(c=>c.path==='/race/board'&&c.status===200);i++)await page.waitForTimeout(100)
  assert.equal(calls.filter(c=>c.path==='/race/board'&&c.status===200).length,1)
  await key('Escape')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  env.down=true

  // 1. Finished while the board is down: said quietly, and the run is kept.
  await run()
  await says(kept)
  assert.equal(await card('.say').getAttribute('class'),'say quiet')
  assert.equal(await card('.place').textContent(),'Not on the board yet')
  const name=await card('.who b').textContent()
  assert.match(name,/^[A-Z][a-z]+[A-Z][a-z]+$/)
  assert.equal(await card('.send').count(),0)
  await shot('outage-card')
  // The server is back, restarted with an empty board: the run goes on by itself.
  env.PLAY=database().db
  env.down=false
  await ranked()
  assert.equal(await card('.place').textContent(),'#1 all time')
  assert.equal(await card('.say').textContent(),'')
  await page.waitForFunction(()=>document.querySelector('article.race .slice li.own'))
  assert.deepEqual(await card('.slice .name').allTextContents(),[name])
  assert.equal(posts(calls,'/race/submit').at(-1).body.name,name)
  await shot('outage-sent')
  log('Board down at the finish: kept, said quietly, then on the board by itself')

  // 2. The ticket arrives, the submit does not, and the server restarts with
  // a new key: the old ticket is refused and a new one taken, by itself.
  await key('r')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  env.down=path=>path==='/race/submit'
  await run(1.7)
  await says(kept)
  env.PLAY=database().db
  env.down=false
  await ranked()
  const sends=calls.filter(c=>c.path==='/race/submit').slice(-2)
  assert.deepEqual(sends.map(c=>c.status),[400,200])
  assert.notEqual(sends[0].body.token,sends[1].body.token)
  log('A ticket from before a restart is replaced')

  // 3. Restart from the card: a clean race on the summit, and the unsent run
  // is offered from the board.
  await key('r')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  env.down=true
  await run(1.6)
  const time=await card('.clock time').textContent()
  await says(kept)
  await key('r')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  assert.equal((await peek()).mark,0)
  assert(await page.locator('.ink-route .watch').isHidden(),'The clock stayed after Restart')
  await key('Escape')
  await leaders.click()
  await card('.unsent').waitFor()
  assert.equal(await card('.unsent span').textContent(),'Your '+time+' isn’t on the board yet.')
  // No count without a board to read it from.
  await card('.board .state .reload').waitFor()
  assert(await card('.board .count').isHidden(),'The count showed without a board')
  assert(await card('.board .everyone').isHidden(),'The total showed without a board')
  await shot('outage-unsent')
  env.down=false
  await card('.offer').click()
  await card('.results').waitFor()
  assert.equal(await card('.clock time').textContent(),time)
  await ranked()
  await page.waitForFunction(t=>document.querySelector('article.race .slice li.own .time')?.textContent===t,time)
  await game.done()
  log('Restart keeps an unsent run; sent later from the board')
}

// With no database the race, the card and local bests all work, and the
// leaderboard is simply not there.
async function local(){
  const game=await visit()
  const {page,calls,run,shot,card}=game
  assert(await page.locator('dialog [data-do="board"]').isHidden())
  await run()
  assert.deepEqual(calls.map(c=>[c.method,c.path,c.status]),[['GET','/race/board',204]])
  for(const q of ['.who','.slice','.trophy'])assert(await card(q).isHidden(),q+' shown without a database')
  assert.equal(await card('.place').textContent(),'')
  assert.equal(await page.locator('.ink-today').count(),0)
  assert.equal(await card('.versus').textContent(),'First finish')
  await shot('card-local')
  // Enter retries: Retry has the focus.
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await run(2.2)
  assert.match(await card('.versus').textContent(),/^Best \d:[0-5]\d\.\d\d$/)
  assert.equal(calls.length,1)
  assert(await page.evaluate(v=>!!localStorage.getItem('rook-race-'+v)&&!localStorage.getItem('swing-racer'),version))
  await game.done()
  log('No database: local bests, no leaderboard')
}

// Touch, upright and on its side: everything on the screen and big enough.
async function touch(){
  const {db,sql}=database()
  // A long count above the board, which must still fit a phone.
  await raced(db,sql,17573)
  // The Get Updates form, in a build that has it, is answered here.
  const subscribed=[]
  const game=await visit({env:{PLAY:db},touch:true,size:[390,844],subscribe:body=>{
    subscribed.push(body)
    return {status:200,body:{ok:true}}
  }})
  const {page,run,shot,card,hud,inView,through,peek,frames,marks,apart}=game
  await page.locator('.ink-controls.touch').waitFor()
  // Pause is the button in the corner, with no Discord before it and no
  // music button: the radio's are under the map. Restart is in Pause's menu.
  const pause=await inView(page.locator('.corner .pause'),'Pause')
  assert(pause.width>=40&&pause.height>=44,'Pause should be a full tap target')
  assert.equal(await page.locator('.corner .music,.corner [data-do="toggleMusic"]').count(),0,'A music button is left in the row')
  assert.equal(await page.locator('.corner a,.corner .discord').count(),0,'Discord in the row')
  assert.equal(await page.locator('.corner>button:not(.ink-live)').count(),1,'Pause should be the only button of the corner\'s own over the play')
  assert.equal(await page.locator('.play>button').count(),0)
  const restart=async()=>{
    await page.locator('.corner .pause').tap()
    await page.locator('dialog .actions [data-do="reset"]').tap()
    await page.waitForFunction(()=>!document.querySelector('dialog').open)
  }
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await game.leave()
  await hud('.watch').waitFor()
  await inView(hud('.watch'),'Clock')
  // Upright, the clock is the map's: under it, at the same left edge.
  {
    const map=await hud('.map').boundingBox(),face=await hud('.watch .face').boundingBox()
    assert(face.y>=map.y+map.height&&face.y-map.y-map.height<=12&&Math.abs(face.x-map.x)<=1,`The clock is not under the map ${JSON.stringify([map,face])}`)
  }
  await shot('touch-portrait-hud')
  // Restart in the pause menu doubles as retry.
  await restart()
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  assert.equal(Math.round((await peek()).position[1]),start.y)
  await run()
  // An empty board: this run is the first on it.
  await card('.place.rank').waitFor()
  assert.equal(await card('.place').textContent(),'#1 all time')
  await card('.slice li.own').waitFor()
  // No count beside the rank.
  assert.equal(await card('.standing .of').count(),0)
  // A first finish opens an outfit: one line under the rank, and nothing pushed out.
  await card('.prize').waitFor()
  assert.match(await card('.prize').textContent(),/^New outfits? unlocked: [A-Z][a-z]+( & [A-Z][a-z]+)?$/)
  for(const q of ['.results header','.clock','.standing','.prize','.slice','.who','.results footer','.stub .credit'])await inView(card(q),'Portrait '+q)
  // The whole card fits: neither the page nor the dialog scrolls.
  assert(await page.evaluate(()=>{
    const d=document.querySelector('dialog'),s=document.scrollingElement
    return d.scrollHeight<=d.clientHeight+1&&s.scrollHeight<=innerHeight+1
  }),'The results card does not fit a phone held upright')
  for(const q of ['.again','.roam','.trophy','.who .change'])assert((await card(q).boundingBox()).height>=44,q+' is too small to tap')
  await shot('touch-portrait-card')
  // What matters on the card is on the screen and not under anything else.
  const seen=async(q,what)=>{
    const box=await inView(card(q),what)
    assert(await card(q).evaluate((e,[x,y])=>e.contains(document.elementFromPoint(x,y)),[box.x+box.width/2,box.y+box.height/2]),
      what+' is covered')
  }
  const essentials=['.clock','.standing','.who .change','.again','.roam']
  // The outfit line, where there is room for it; the smallest frames leave it out.
  async function prizeAt(at){
    if(await card('.prize').isVisible()){
      await seen('.prize',`${at} outfit line`)
      log(at,'outfit line in view')
    }else log(at,'outfit line left out')
  }
  await prizeAt('390x844')
  // Get Updates, in a build made with SIGNUP=on: under the buttons, always
  // open, and the field never takes the focus by itself.
  const form=await card('.news').count()>0
  const email=card('#signup-results')
  const fits=()=>page.evaluate(()=>{
    const d=document.querySelector('dialog'),s=document.scrollingElement
    return d.scrollHeight<=d.clientHeight+1&&s.scrollHeight<=innerHeight+1
  })
  // Where Get Updates shows, and what gave way for it, at each size.
  async function signupAt(at){
    if(!form)return
    const gave=[]
    const [rows,all]=await card('.slice li').evaluateAll(l=>[l.filter(e=>e.offsetParent).length,l.length])
    if(!await card('.slice').isVisible())gave.push('rows around the player')
    else if(rows<all)gave.push('rows to '+rows)
    if(await card('.news').isHidden()){
      log(at,'Get Updates left out; gave way:',gave.concat('the sign-up').join(', '))
      return
    }
    if(await card('.news small').isHidden())gave.push('the small line')
    for(const q of ['.news label','#signup-results','.news .signup button'])await seen(q,`${at} Get Updates ${q}`)
    log(at,'Get Updates in view; gave way:',gave.join(', ')||'nothing')
  }
  if(form){
    assert.equal(await card('.news label').textContent(),'Get Updates')
    for(const q of ['.news label','#signup-results','.news .signup button','.news small'])await seen(q,'Portrait '+q)
    assert(await fits(),'The results card with Get Updates does not fit a phone held upright')
    assert(await card('.again').evaluate(e=>e===document.activeElement),'Retry should hold the focus')
    assert(await email.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))>=16)
    for(const [width,height] of [[360,640],[320,568]]){
      const at=`${width}x${height}`
      await page.setViewportSize({width,height})
      for(const q of essentials)await seen(q,`${at} card ${q}`)
      assert(await fits(),`The results card scrolls the page at ${at}`)
      await signupAt(at)
      await prizeAt(at)
      await shot('touch-'+at+'-card')
    }
    await page.setViewportSize({width:390,height:844})
    // R and Escape typed in the field neither retry nor close the card, and
    // a plainly wrong address is refused without a request.
    const steady=()=>Promise.all(['.results header','.clock','.standing','.who','.results footer'].map(q=>card(q).boundingBox()))
    const before=await steady()
    await email.tap()
    await page.keyboard.type('Rr')
    assert.equal(await email.inputValue(),'Rr')
    await page.keyboard.press('Enter')
    assert.equal(await card('.news .said').textContent(),'That email doesn’t look right')
    assert.equal(subscribed.length,0)
    await page.keyboard.press('Escape')
    assert(await page.evaluate(()=>document.querySelector('dialog').open),'Escape in the sign-up field closed the card')
    assert.equal((await peek()).race,'done')
    assert(await email.evaluate(e=>e!==document.activeElement))
    await email.fill('')
    await page.waitForTimeout(400)
    assert.deepEqual(await steady(),before,'Typing in Get Updates moved the card')
  }else{
    assert.equal(await page.locator('.ink-controls .news, .ink-controls .signup').count(),0)
    log('Built without SIGNUP=on: no Get Updates form')
  }
  // Change in place. A field under sixteen pixels makes a phone zoom the page on focus.
  const before=await card('.results header').boundingBox()
  await card('.who .change').tap()
  assert(await card('#race-name').evaluate(e=>parseFloat(getComputedStyle(e).fontSize))>=16)
  await card('#race-name').fill('Thumbs')
  // The card does not move when the field takes focus.
  assert.deepEqual(await card('.results header').boundingBox(),before)
  for(const q of ['#race-name','.who .keep'])await inView(card(q),'Portrait '+q)
  await card('.who .keep').tap()
  await page.waitForFunction(()=>document.querySelector('article.race .who b').textContent==='Thumbs'&&
    document.querySelector('article.race #race-name').hidden)
  await card('.trophy').tap()
  await card('.board li.own').first().waitFor()
  assert.equal(await card('.board .everyone').textContent(),'17,574 total players')
  assert.match(await card('.board .count').textContent(),/^(Top \d+|\d+ players?)$/)
  for(const q of ['.board header','.everyone','.count','.list','.list li.own','.rename'])await inView(card(q),'Portrait board '+q)
  await shot('touch-portrait-board')
  await page.setViewportSize({width:844,height:390})
  for(const q of ['.board header','.everyone','.count'])await inView(card(q),'Landscape board '+q)
  await shot('touch-landscape-board')
  await card('.back').tap()
  for(const q of ['.results header','.clock','.results footer','.slice li.own','.who','.stub .credit'])await inView(card(q),'Landscape '+q)
  assert(await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollHeight<=d.clientHeight+1}),
    'The results card does not fit a phone on its side')
  await shot('touch-landscape-card')
  for(const q of essentials)await seen(q,'Landscape '+q)
  await signupAt('844x390')
  await prizeAt('844x390')
  // A small phone on its side and the X card's frame: the card and the
  // board still show what matters without scrolling the page.
  for(const [width,height] of [[568,320],[393,206]]){
    const at=`${width}x${height}`
    await page.setViewportSize({width,height})
    for(const q of essentials)await seen(q,`${at} card ${q}`)
    assert(await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollHeight<=d.clientHeight+1}),
      `The results card scrolls the page at ${at}`)
    await signupAt(at)
    await prizeAt(at)
    await shot('touch-'+at+'-card')
    await card('.trophy').tap()
    await card('.board li.own').first().waitFor()
    for(const q of ['.back','.rename .change'])await inView(card(q),`${at} board ${q}`)
    // Change takes a tap where it shows: nothing over it, and not cut off by the card.
    assert(await card('.rename .change').evaluate(b=>{
      const r=b.getBoundingClientRect(),c=b.closest('article').getBoundingClientRect()
      return r.top>=c.top-.5&&r.bottom<=c.bottom+.5&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.change')===b
    }),`${at} board: Change cannot be tapped`)
    await card('.back').tap()
  }
  await page.setViewportSize({width:844,height:390})
  // Free roam stays at the finish, with no run armed.
  await card('.roam').tap()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  assert.equal((await peek()).race,'idle')
  assert.notEqual(Math.round((await peek()).position[1]),start.y)
  const button=await inView(page.locator('.corner .pause'),'Landscape pause')
  // The corner map is back, the city alone, clear of the pause button.
  await hud('.map').waitFor()
  await frames(2)
  assert(apart(await inView(hud('.map'),'Free roam map'),button),'The map is under the pause button')
  assert.equal(await marks(),0,'A checkpoint on the free-roam map')
  // Back on the summit: no record line, and no controls line on touch.
  await restart()
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  assert.equal(await page.locator('.ink-today').count(),0)
  assert(await page.locator('.play .cue').isHidden(),'The controls line shown on touch')
  await shot('touch-landscape-summit')
  if(form){
    // The pause menu's Get Updates: a join there shows on the list in
    // both places, and is remembered.
    await page.locator('.corner .pause').tap()
    await page.waitForFunction(()=>document.querySelector('dialog').open)
    const menuEmail=page.locator('#signup-menu')
    await menuEmail.tap()
    await menuEmail.fill('Thumbs@Example.com')
    await page.locator('.ink-controls dialog>article:first-child>.stub>.news .signup button').tap()
    await page.locator('.ink-controls dialog>article:first-child>.stub>.news .done').waitFor()
    assert.equal(await page.locator('.ink-controls dialog>article:first-child>.stub>.news .done').textContent(),'You’re on the list')
    assert.equal(subscribed.length,1)
    assert.equal(subscribed[0].email,'thumbs@example.com')
    assert.equal(subscribed[0].source,'menu')
    assert.equal(subscribed[0].hp,'')
    assert(!('site' in subscribed[0]))
    assert.equal(await page.evaluate(()=>localStorage.getItem('swing-signup')),'joined')
  }else{
    assert.deepEqual(game.away.filter(r=>/subscribe|api\.earthtojake\.com/.test(r.url)),[],'A build without the form asks nothing of its address')
  }
  await game.done()
  log('Touch in both orientations passed')
}

// A standard gamepad: the run goes on by itself, the letter wheel changes the name, then the board.
async function gamepad(){
  const {db,sql}=database()
  const game=await visit({env:{PLAY:db,live:240},init:()=>{
    const pad={index:0,connected:true,mapping:'standard',axes:[0,0,0,0],
      buttons:Array.from({length:17},()=>({pressed:false,value:0}))}
    navigator.getGamepads=()=>[pad]
    Document.prototype.hasFocus=()=>true
    window.press=async i=>{
      const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      pad.buttons[i]={pressed:true,value:1}
      await frame()
      pad.buttons[i]={pressed:false,value:0}
      await frame()
    }
    window.plug=()=>window.dispatchEvent(Object.assign(new Event('gamepadconnected'),{gamepad:pad}))
  }})
  const {page,run,shot,card,calls}=game
  const A=0,UP=12,DOWN=13,LEFT=14,RIGHT=15,B=1
  const press=(...buttons)=>page.evaluate(async list=>{for(const b of list)await window.press(b)},buttons)
  await page.evaluate(()=>window.plug())
  await press(RIGHT)
  await page.locator('.ink-controls.controller').waitFor()
  // The count shows, and a pad never moves the focus onto it.
  await page.locator('.ink-live.on').waitFor()
  await press(A)
  assert.notEqual(await page.evaluate(()=>document.activeElement?.className),'ink-live on')
  await run()
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ink-live')).visibility==='hidden')
  await page.waitForTimeout(600)
  await card('.place.rank').waitFor()
  assert.equal(posts(calls,'/race/submit')[0].body.input,'gamepad')
  // Focus starts on Retry. Up reaches Change, A opens the field, and the wheel spells a name.
  assert(await card('.again').evaluate(e=>e===document.activeElement),'Retry should hold the focus')
  await press(UP)
  assert(await card('.who .change').evaluate(e=>e===document.activeElement),'Up should reach Change')
  await press(A)
  assert(await card('#race-name').evaluate(e=>e===document.activeElement))
  await card('#race-name').evaluate(e=>{e.value='AAA'})
  await press(UP,RIGHT,DOWN,RIGHT,UP,UP)
  assert.equal(await card('#race-name').inputValue(),'B-C')
  await shot('gamepad-card')
  await press(A)
  assert(await card('.who .keep').evaluate(e=>e===document.activeElement))
  await press(A)
  await page.waitForFunction(()=>document.querySelector('article.race .who b').textContent==='B-C')
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times WHERE name='B-C' AND input_type='gamepad'").get().n,2)
  // Up to the trophy, into the board, where the list holds the focus, and back out with B.
  for(let i=0;i<8&&!await card('.trophy').evaluate(e=>e===document.activeElement);i++)await press(UP)
  await press(A)
  await card('.board li.own').first().waitFor()
  assert.equal(await card('.list').evaluate(e=>e===document.activeElement),true)
  // B is Free roam.
  await press(B)
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  assert.equal((await game.peek()).race,'idle')
  // The pause menu's Account tile opens its page, the name first, on
  // the person playing.
  // The D-pad moves across the people, down through the outfits and to the
  // rope colors, A applies at once, a locked outfit stays as it was, and B
  // goes back to the menu, then closes it.
  const MENU=9
  await press(MENU)
  await page.waitForFunction(()=>document.querySelector('dialog').open)
  const label=()=>page.evaluate(()=>document.activeElement?.textContent.trim()||'')
  for(let i=0;i<16&&await label()!=='Customizer';i++)await press(RIGHT)
  assert.equal(await label(),'Customizer','The D-pad should reach the Account tile')
  await press(A)
  await page.locator('article.panel .outfits').waitFor()
  await page.waitForTimeout(400)
  const focused=()=>page.evaluate(()=>{
    const d=document.activeElement?.dataset||{}
    return d.person||d.outfit||d.web||document.activeElement?.className
  })
  assert.equal(await focused(),'rook','The panel should open on the person playing')
  // Another person, where this build has one: they arrive, then Rook again.
  const say=()=>page.locator('.outfit-say').textContent()
  const other=await page.evaluate(()=>document.querySelectorAll('[data-person]')[1]?.dataset.person)
  if(other){
    await press(RIGHT)
    assert.equal(await focused(),other)
    await press(A)
    await page.waitForFunction(()=>/^Playing /.test(document.querySelector('.outfit-say').textContent),null,{timeout:60000})
    assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('swing-character'))).person,other)
    await press(LEFT)
    await press(A)
    assert.equal(await say(),'Playing Rook')
    assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('swing-character'))).person,undefined)
  }
  await press(DOWN)
  assert.equal(await focused(),'dusk','Down from Rook should reach the outfit on the left')
  await press(RIGHT)
  assert.equal(await focused(),'tide')
  await press(A)
  const worn=()=>page.evaluate(()=>document.querySelector('[data-outfit][aria-pressed="true"]').dataset.outfit)
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('swing-character')))
  assert.equal(await worn(),'tide')
  assert.equal(await page.locator('.outfit-say').textContent(),'Wearing Tide')
  assert.equal((await stored()).outfit,'tide')
  assert.equal(await page.evaluate(()=>rook.outfit.id),'tide')
  // The run just finished opened the outfit a finish asks for.
  await press(DOWN)
  assert.equal(await focused(),'ember')
  assert.equal(await page.locator('[data-outfit="ember"]').getAttribute('aria-disabled'),null)
  await press(RIGHT)
  assert.equal(await focused(),'gold')
  if(await page.locator('[data-outfit="gold"]').getAttribute('aria-disabled')==='true'){
    await press(A)
    assert.equal(await worn(),'tide','A locked outfit should change nothing')
    assert.equal(await page.locator('.outfit-say').textContent(),'Gold · Finish under 1:30')
  }
  await press(DOWN)
  assert.equal(await focused(),'violet')
  await press(LEFT)
  assert.equal(await focused(),'mint')
  await press(A)
  assert.equal(await page.locator('[data-web="mint"]').getAttribute('aria-pressed'),'true')
  assert.equal(await page.locator('.outfit-say').textContent(),'Rope color: Mint')
  assert.equal((await stored()).rope,'mint')
  // Up from the people is the name's Save, left of it the name's field,
  // where A goes back to Save, and up from Save is Back.
  for(let i=0;i<4;i++)await press(UP)
  assert.equal(await focused(),'keep','Up from the people should reach the name\'s Save')
  await press(LEFT)
  assert.equal(await page.evaluate(()=>document.activeElement?.name),'name','Left of Save should be the name\'s field')
  await press(A)
  assert.equal(await focused(),'keep')
  await press(UP)
  assert.equal(await focused(),'back','Up from Save should reach Back')
  await press(B)
  await page.waitForFunction(()=>document.querySelector('article.panel').hidden&&document.querySelector('dialog').open)
  assert.equal(await label(),'Customizer','B should return to the tile that opened the page')
  await press(B)
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await game.done()
  log('Gamepad: sent by itself, letter wheel rename, board, B and the Account page passed')
}

// Nothing is sent while the run is flown. The finish asks for a ticket and
// puts the run on the board at once, under a name picked for the player.
async function quiet(){
  const {db,sql}=database()
  const game=await visit({env:{PLAY:db}})
  const {page,run,card,calls,attempted,sentAttempts,hide}=game
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await page.keyboard.press('Space')
  await game.leave()
  // The race's news reaches the attempt tracker as the game paints a frame,
  // as it would for a player, and only while the page is on show: let one
  // through before the page goes out of sight.
  await game.frames(2)
  await game.rest(5)
  assert.equal(calls.filter(c=>c.method==='POST').length,0)
  assert.equal(attempted.length,0,'An attempt record sent during the run')
  // Out of sight mid-run: the attempt is recorded as hidden, by beacon. Back,
  // and played on, the same attempt finishes and its record replaces the first.
  await hide(true)
  const hidden=await sentAttempts(1)
  assert.deepEqual([hidden.status,hidden.type,hidden.body.end,hidden.body.splits.length,hidden.body.revision],
    [204,'ping','hidden',0,1])
  assert(hidden.body.elapsed_cs>=500,'Hidden after '+hidden.body.elapsed_cs)
  await hide(false)
  await run()
  await card('.place.rank').waitFor()
  const back=await sentAttempts(2)
  assert.deepEqual([back.status,back.body.attempt,back.body.revision,back.body.end,back.body.breaks,back.body.splits.length],
    [204,hidden.body.attempt,2,'finish',1,rings.length])
  assert.deepEqual(sql.prepare('SELECT end_reason,rings,revision,breaks FROM race_attempts').all().map(r=>({...r})),
    [{end_reason:'finish',rings:rings.length,revision:2,breaks:1}])
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.path),['/race/start','/race/submit'])
  const name=await card('.who b').textContent()
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM race_times WHERE name=?").get(name).n,2)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('swing-racer')).name),name)
  assert.equal(calls.filter(c=>c.path==='/play').length,0)
  await game.done()
  log('Nothing sent during the run, then the finish is sent by itself')
}

// Where a page of the pause menu stands: in the middle of the screen's
// height on every screen; at the right edge, the row's, on a desktop (no
// touch, 720 pixels wide or more), else in the middle across too. The
// results card stands in the middle everywhere (`middle`).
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
// Paused, the HUD steps back: none of it behind the card.
async function stepsBack(page,what){
  for(const q of ['.ink-route','.corner','.ink-live','.ink-city','.ink-radio','#made-with'])
    assert(await page.locator(q).first().isHidden(),`${what}: ${q} shows behind the card`)
}

// Multiplayer, with the count of who is playing: the way to its page, and
// clear of the rest of the HUD: left of the course in the top row, with and
// without the link a frame such as the X card puts in the corner. The game
// asks for the count `every` 30 seconds; when it shows and what the Worker
// counts are test/live.test.mjs's, so these visits wait on no second ask.
const asking=every+15000
const pill={
  // Waits out the next ask and the fade in or out, however slow the frames.
  settled:(page,on)=>page.waitForFunction(on=>{
    const node=document.querySelector('.ink-live'),style=node&&getComputedStyle(node)
    return node?.classList.contains('on')===on&&(on?style.visibility==='visible'&&style.opacity==='1':style.visibility==='hidden')
  },on,{timeout:asking}),
  // The link a framed page shows in its corner, as the page adds it.
  frame:(page,on)=>page.evaluate(([on,html])=>{
    document.getElementById('open-full')?.remove()
    if(on)document.body.insertAdjacentHTML('afterbegin',html)
  },[on,fullGame('http://localhost')]),
  // Every visible box of `queries` apart from every visible box of `against`.
  async apart(game,what,against,queries){
    const boxes=async list=>{
      const found=[]
      for(const q of list)for(const node of await game.page.locator(q).all()){
        if(!await node.isVisible())continue
        const box=await node.boundingBox()
        if(box&&box.width&&box.height)found.push([q,box])
      }
      return found
    }
    for(const [a,p] of await boxes(against))for(const [q,box] of await boxes(queries))
      assert(game.apart(p,box),`${what}: ${a} overlaps ${q} ${JSON.stringify([p,box])}`)
  },
  hud:['.ink-route .watch .face','.ink-route .note','.ink-route .split','.ink-route .map','.ink-route .hint','.ink-route .tip .range',
    '.ink-today','.ink-controls .cue','.ink-controls output','#open-full'],
  thumbs:['.ink-controls .corner .pause','.ink-controls [data-hold]','.ink-controls .stick',
    '.ink-radio .radio-bar button'],
  // The top row, which the first-visit line and the strip under it keep below.
  top:['.ink-route .map','.ink-controls .corner .pause','.ink-live .chip','.ink-city .toggle .chip','#open-full'],
  intro:['.ink-route .hint','.ink-controls .play .cue']
}
// Notes when the pill first shows, when the first-visit line
// goes and whether a number ever rolled.
const watchPill=()=>{
  window.seen={}
  new MutationObserver(()=>{
    const t=performance.now(),q=s=>document.querySelector(s)
    if(!seen.on&&q('.ink-live.on'))seen.on=t
    if(seen.hint&&!seen.hintGone&&!q('.ink-route .hint:not([hidden])'))seen.hintGone=t
    if(!seen.hint&&q('.ink-route .hint:not([hidden])'))seen.hint=t
    if(!seen.clock&&q('.ink-route .watch:not([hidden])'))seen.clock=t
    if(q('.ink-live .n b.out'))seen.rolled=true
  }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden']})
}

async function liveDesktop(){
  const env={PLAY:database().db,live:187}
  const game=await visit({env,init:watchPill})
  const {page,leave,rest,inView,card,shot}=game
  const node=page.locator('.ink-live'),chip=page.locator('.ink-live .chip')
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await pill.settled(page,true)
  // Multiplayer: the word and the count, first in the top row, as a real
  // button that opens its page.
  assert.equal(await page.locator('.ink-live .n b').textContent(),'187')
  assert.equal(await node.evaluate(e=>e.tagName),'BUTTON')
  assert.equal(await node.getAttribute('aria-label'),spoken(187))
  assert.match(await chip.innerText(),/^multiplayer\s*187$/i)
  await shot('live-desktop-load')
  const corner=await inView(chip,'Desktop Multiplayer'),city=await inView(page.locator('.ink-city .toggle .chip'),'Desktop course')
  assert(Math.abs(corner.y+corner.height/2-city.y-city.height/2)<2&&corner.x+corner.width<city.x,'Multiplayer is not left of the course')
  // During a run: clear of the clock, its note and the map.
  await leave()
  await rest(.3)
  await page.locator('.ink-route .watch').waitFor()
  await inView(chip,'960x540 Multiplayer')
  await pill.apart(game,'960x540 run',['.ink-live .chip'],pill.hud)
  await shot('live-desktop-run')
  // In a narrow window the row stays one row, clear of the map and of the
  // clock, which goes under the map there; the people stand for the word.
  await page.setViewportSize({width:340,height:600})
  await game.frames(3)
  await inView(chip,'340x600 Multiplayer')
  assert(await page.locator('.ink-live .name').isHidden(),'340x600: the word Multiplayer in a phone\'s row')
  await pill.apart(game,'340x600 run',['.ink-live .chip','.ink-city .toggle .chip','.corner .pause'],pill.hud)
  {
    const map=await page.locator('.ink-route .map').boundingBox(),face=await page.locator('.ink-route .watch .face').boundingBox()
    assert(face.y>=map.y+map.height&&Math.abs(face.x-map.x)<=1,`340x600: the clock is not under the map ${JSON.stringify([map,face])}`)
  }
  await shot('live-desktop-narrow')
  // One row: Multiplayer, the course, Pause, and no Discord. With a longer
  // name, nothing in it meets.
  await page.setViewportSize({width:1280,height:720})
  assert.equal(await page.locator('.corner .discord,.corner a').count(),0,'Discord in the row')
  const chips=['.ink-live .chip','.ink-city .toggle .chip','.corner .pause']
  const edge=Math.min(28,Math.max(12,1280*.02))
  for(const name of [null,'A Course Of Twenty Four!']){
    if(name)await page.evaluate(name=>document.querySelector('.ink-city .toggle .name').textContent=name,name)
    await game.frames(3)
    // The pills as drawn: Pause's disc is its ::before.
    const row=await page.evaluate(chips=>chips.map(s=>{
      const e=document.querySelector(s),r=e.getBoundingClientRect()
      if(!e.matches('.corner>*'))return r.toJSON()
      const d=parseFloat(getComputedStyle(e,'::before').width)
      return {x:r.x+(r.width-d)/2,y:r.y+(r.height-d)/2,width:d,height:d}
    }),chips)
    for(const [i,b] of row.entries()){
      // One row of pills, all of one height, Pause round.
      assert(Math.abs(b.y-row[1].y)<1.5&&Math.abs(b.height-row[1].height)<1.5,`${chips[i]} is not in the row: ${JSON.stringify(row)}`)
      if(i>1)assert(Math.abs(b.width-b.height)<.5,chips[i]+' is not round')
      if(i)assert(b.x>row[i-1].x+row[i-1].width&&b.x-row[i-1].x-row[i-1].width<16,`The row is out of order: ${JSON.stringify(row)}`)
    }
    await pill.apart(game,'1280x720 run',chips,pill.hud)
    // The clock is the map's: beside it, level with its top.
    const face=await page.locator('.ink-route .watch .face').boundingBox(),map=await page.locator('.ink-route .map').boundingBox()
    assert(face.x>=map.x+map.width&&face.x-map.x-map.width<=12&&Math.abs(face.y-map.y)<=1.5,`The clock is not beside the map: ${JSON.stringify([map,face])}`)
    const end=await page.locator('.corner .pause').boundingBox()
    assert(Math.abs(1280-end.x-end.width-edge)<=1,'Pause is not at the right edge')
  }
  // "Made with RenderBoy" has the foot's corner to itself, at the same edge.
  const made=await page.locator('#made-with').boundingBox()
  assert(Math.abs(1280-made.x-made.width-edge)<=1,`The credit is not in the corner: ${JSON.stringify(made)}`)
  await shot('live-desktop-wide')
  await page.setViewportSize({width:960,height:540})
  // Back on the summit (R): clear of everything there too.
  await page.keyboard.press('r')
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await game.frames(3)
  await pill.apart(game,'Desktop summit',['.ink-live .chip'],pill.hud)
  await shot('live-desktop-summit')
  // A click opens the Multiplayer page straight from play, with an X back
  // to the game and no Back, at the right edge, in the middle of the
  // height, the HUD stepped back; Enter on the focused button does the
  // same, and Escape closes it.
  const crowd=q=>page.locator('dialog[open] article.panel .crowd-card '+q)
  await node.click()
  await crowd('h2').waitFor()
  assert.notEqual(await page.evaluate(()=>document.activeElement?.classList.contains('ink-live')),true)
  assert(await crowd('.close').isVisible()&&await crowd('.back').count()===0,'An X alone on a page opened from play')
  await stepsBack(page,'Multiplayer from play')
  await placed(page,'Multiplayer from play')
  await shot('live-desktop-multiplayer')
  await crowd('.close').click()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await pill.settled(page,true)
  await node.focus()
  await page.keyboard.press('Enter')
  await crowd('h2').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  // From the pause card the board is its page, in its place, and Back
  // goes to the card.
  await page.keyboard.press('Escape')
  const entry=page.locator('dialog[open] article:not(.race) [data-do="board"]')
  await entry.waitFor()
  await placed(page,'The pause card')
  await entry.click()
  await card('.board').waitFor()
  await placed(page,'The board from the menu')
  await card('.board .back').click()
  await entry.waitFor()
  await placed(page,'The pause card after the board')
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await game.done()
  log('Multiplayer on a desktop: the word and the count first in the one row, no Discord, the clock by the map, its page straight from play at the right edge where the pause card and the board stand')
}

async function liveTouch(){
  const env={PLAY:database().db,live:18700}
  const game=await visit({env,touch:true,size:[390,844],init:watchPill})
  const {page,leave,rest,inView,card,shot}=game
  const node=page.locator('.ink-live'),chip=page.locator('.ink-live .chip'),pause=page.locator('.ink-controls .corner .pause')
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
  await pill.settled(page,true)
  await page.locator('.ink-route .hint').waitFor()
  await shot('live-touch-load')
  // On a phone the people stand for the word, and the count is beside them.
  assert(await page.locator('.ink-live .name').isHidden(),'The word Multiplayer in a phone\'s row')
  assert.equal(await page.locator('.ink-live .n b').textContent(),'18,700')
  // One row at the top: Multiplayer, the course, then Pause, each a full
  // target for a thumb, Pause at the right edge, all clear of the reach a
  // thumb on the action buttons is read with, on every width: it never
  // wraps, and has no Discord. In a frame, where the link to the full game
  // holds the corner, the row is Multiplayer and Pause, left of the link or
  // under it.
  assert.equal(await page.locator('.corner .discord,.corner a').count(),0,'Discord in the row')
  const city=page.locator('.ink-city .toggle .chip')
  const corner=['.ink-controls .corner .pause']
  const edgeOf=w=>Math.min(28,Math.max(12,w*.02))
  // On a phone on its side the title card shares the top with the row, and
  // on the narrower ones the count gives way, in its place, while it shows.
  const row=async (what,w,h)=>{
    const side=h<=480&&w>=1.5*h
    const titled=side&&w<=899&&await page.locator('.ink-route .hint:not([hidden])').count()>0
    const t=await inView(city,what+' city')
    if(titled)await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ink-live')).visibility==='hidden')
    const c=await node.boundingBox()
    assert(c.height>=44,`${what}: a ${c.height}px target`)
    if(!titled)await inView(chip,what)
    assert(Math.abs(t.y+t.height/2-c.y-c.height/2)<2,`${what}: Multiplayer is not in the course's row`)
    assert(c.x+c.width<=t.x&&t.x-c.x-c.width<16,`${what}: Multiplayer is not beside the course`)
    let last=t
    for(const q of corner){
      const p=await inView(page.locator(q),`${what} ${q}`)
      assert(p.width>=40&&p.height>=44,`${what}: a ${p.width}x${p.height}px ${q}`)
      assert(Math.abs(p.y+p.height/2-last.y-last.height/2)<2,`${what}: ${q} is not in the row`)
      assert(p.x>=last.x+last.width-.5&&p.x-last.x-last.width<16,`${what}: ${q} is out of order`)
      for(const hold of await page.locator('.ink-controls [data-hold]').all()){
        const r=await hold.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2
        const dx=Math.max(p.x-x,0,x-p.x-p.width),dy=Math.max(p.y-y,0,y-p.y-p.height)
        assert(Math.hypot(dx,dy)-r.width/2>=REACH,`${what}: ${q} is in reach of a thumb on ${await hold.getAttribute('data-hold')}`)
      }
      last=p
    }
    assert(Math.abs(w-last.x-last.width-edgeOf(w))<=1,`${what}: Pause is not at the right edge`)
    // The map keeps its corner: the row stops short of it.
    const map=await page.locator('.ink-route .map').boundingBox()
    if(map)assert(c.x>=map.x+map.width,`${what}: the row runs into the map ${JSON.stringify([map,c])}`)
  }
  const under=async (what,w,h)=>{
    // The X card's own size: the title card takes the count's place while
    // it shows.
    if(w<=419&&h<=300&&await page.locator('.ink-route .hint:not([hidden])').count()>0){
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ink-live')).visibility==='hidden')
      return
    }
    const p=await pause.boundingBox(),c=await inView(chip,what),b=await node.boundingBox()
    assert(b.height>=44,`${what}: a ${b.height}px target`)
    assert(c.x+c.width<=p.x&&p.x-(c.x+c.width)<16,`${what}: Multiplayer is not beside the pause button`)
    assert(Math.abs(c.y+c.height/2-(p.y+p.height/2))<=2,`${what}: Multiplayer is not level with the pause button`)
    const link=await page.locator('#open-full').boundingBox()
    assert(game.apart(link,p)&&game.apart(link,c),`${what}: the row meets the link to the full game`)
  }
  // A phone upright and on its side, and in a frame the X card's own size.
  // The column's other sizes follow from the same few rules.
  const sizes=[[390,844],[844,390],[740,345]],xcard=[[393,206]]
  // On the summit, with and without the X card's link: clear of
  // everything, and the first-visit line clear of the top row.
  for(const framed of [false,true]){
    await pill.frame(page,framed)
    for(const [w,h] of framed?xcard:sizes){
      await page.setViewportSize({width:w,height:h})
      await game.frames(3)
      const what=`${w}x${h}${framed?' framed':''} summit`
      if(framed)await under(what,w,h)
      else await row(what,w,h)
      await pill.apart(game,what,['.ink-live .chip','.ink-live'],[...pill.hud,...pill.thumbs])
      await pill.apart(game,what,pill.intro,pill.top)
      if(!framed&&w===390)await shot(`live-touch-${w}-summit`)
      if(framed)await shot('live-touch-xcard')
    }
  }
  await pill.frame(page,false)
  await page.setViewportSize({width:390,height:844})
  // A tap opens the Multiplayer page in the middle of the screen, the HUD
  // stepped back; its X alone goes back to play. The leaderboard, from the
  // menu, has Back, to the menu, and no stub.
  const crowd=q=>page.locator('dialog[open] article.panel .crowd-card '+q)
  await node.tap()
  await crowd('h2').waitFor()
  assert(await crowd('.close').isVisible()&&await crowd('.back').count()===0,'An X alone on a page opened from play')
  await stepsBack(page,'Multiplayer from play on a phone')
  await placed(page,'Multiplayer from play on a phone')
  await crowd('.close').tap()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await page.locator('.corner .pause').tap()
  await placed(page,'The pause card on a phone')
  await page.locator('dialog .actions [data-do="board"]').tap()
  await card('.board .back').waitFor()
  await placed(page,'The board on a phone')
  assert(await card('.board .close').isHidden(),'An X shown on a board opened from the menu')
  assert(await page.locator('article.race>.stub').isHidden(),'The stub shows under the board')
  await card('.board .back').tap()
  await page.locator('dialog [data-do="resume"]').first().tap()
  await page.waitForFunction(()=>!document.querySelector('dialog').open)
  await pill.settled(page,true)
  // During a run Multiplayer is clear of the clock and everything else.
  await leave()
  await rest(.3)
  await page.locator('.ink-route .watch').waitFor()
  for(const framed of [false,true]){
    await pill.frame(page,framed)
    for(const [w,h] of framed?xcard:[...sizes,[320,568]]){
      await page.setViewportSize({width:w,height:h})
      await game.frames(3)
      const what=`${w}x${h}${framed?' framed':''} run`
      const side=h<=480&&w>=1.5*h
      // The X card's own size: the race clock and its notes reach the
      // pill's place, and it gives way to them.
      if(framed&&(w<=384||h<=300)){
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ink-live')).visibility==='hidden')
        await shot('live-touch-xcard-run')
        continue
      }
      assert(await node.evaluate(e=>getComputedStyle(e).visibility==='visible'),what+': hidden during a run')
      if(framed)await under(what,w,h)
      else await row(what,w,h)
      await pill.apart(game,what,['.ink-live .chip','.ink-live'],[...pill.hud,...pill.thumbs])
      if(!framed){
        // The clock is the map's: under it upright, beside it on its side,
        // where it keeps left of Jump.
        const face=await page.locator('.ink-route .watch .face').boundingBox(),map=await page.locator('.ink-route .map').boundingBox()
        if(!side&&w<=599)assert(face.y>=map.y+map.height&&face.y-map.y-map.height<=12&&Math.abs(face.x-map.x)<=1,
          `${what}: the clock is not under the map ${JSON.stringify([face,map])}`)
        else{
          const jump=await page.locator('[data-hold="jump"]').boundingBox()
          assert(face.x>=map.x+map.width&&face.x-map.x-map.width<=12&&Math.abs(face.y-map.y)<=1.5&&face.x+face.width<jump.x,
            `${what}: the clock is not beside the map, left of Jump ${JSON.stringify([face,map,jump])}`)
          if(w===740)await shot('live-touch-side-run')
        }
        await pill.apart(game,what,['.ink-route .watch .face','.ink-route .map'],[...pill.thumbs,'.ink-city .toggle .chip'])
      }
      if(!framed&&w===390){
        // A long course name stays in its place, clear of the map.
        await page.evaluate(()=>{const n=document.querySelector('.ink-city .toggle .name');n.dataset.was=n.textContent;n.textContent='A Course Of Twenty Four!'})
        await game.frames(2)
        await row(what+', a long name',w,h)
        await pill.apart(game,what+', a long name',['.ink-city .toggle .chip','.ink-live .chip'],pill.hud)
        await shot('live-touch-run')
        await page.evaluate(()=>{const n=document.querySelector('.ink-city .toggle .name');n.textContent=n.dataset.was})
      }
      if(!framed&&w===844)await shot('live-touch-landscape')
    }
  }
  await game.done()
  log('Multiplayer on a touch screen: one row with the course and Pause on every width, no Discord, the clock by the map, clear of the HUD upright, on its side and framed, its page in the middle')
}

// A course of four orbs in a line off the summit, as the maker keeps one.
const made=decode(encode({city:'sunset',start:{x:94,y:461,z:294},
  orbs:Array.from({length:4},(_,i)=>({x:94-40-60*i,y:40,z:294-30*(i%3)}))}))
const bench={start:made.start,orbs:made.orbs,orb:true}
// The Map page's box and its first row, every frame from now until the
// community's part of the list has arrived and a few frames more: none may
// move as the page fills, the first time most of all, while its script is
// still on its way.
const steady=page=>page.evaluate(()=>new Promise(done=>{
  const seen=[],boxes=()=>[...document.querySelectorAll('dialog[open] article.panel:not([hidden]),dialog[open] .map-page .go')]
    .map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round).join(',')}).join(' ')
  let after=0,early=false
  const step=()=>{
    const open=!!document.querySelector('dialog[open] .map-page')
    const arrived=[...document.querySelectorAll('dialog[open] .map-page .community .note')].some(n=>n.textContent!=='Loading…')
    if(open&&!arrived)early=true
    if(open)seen.push(boxes())
    if(arrived&&++after>5||seen.length>900)return done({moves:[...new Set(seen)],early,frames:seen.length})
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}))
// The list's script, held back a while the first time it is asked for.
const slow=page=>page.route(/\/assets\/pick-[^/]+\.js$/,async route=>{
  await new Promise(r=>setTimeout(r,1500))
  return route.fallback()
})

async function courses(){
  const {db,sql}=database()
  const game=await visit({env:{PLAY:db},size:[1280,720],storage:{'swing-course-bench-sunset':JSON.stringify(bench)}})
  const {page,calls,frames,shot,done}=game
  const name=()=>page.locator('.ink-city .toggle .name').textContent()
  const t=()=>page.evaluate(()=>study.draw({steps:0,blind:true}).t)
  // Play goes on: nothing over the game, which steps by its own loop.
  async function playing(what){
    assert.equal(await page.locator('dialog[open]').count(),0,what+': a card is still up')
    assert(await page.locator('.ink-maker').isHidden(),what+': still in the maker')
    const before=await t()
    await frames(20)
    assert(await t()>before,what+': the game is held')
  }
  await page.locator('.ink-city.on .toggle').waitFor()
  assert.equal(await name(),'Sunset City')
  await shot('courses-desktop-pills')
  // The course opens the Map page straight from play. The first opening:
  // the list's script held back, and nothing on the page moves as it fills.
  await slow(page)
  const sampled=steady(page)
  await page.locator('.ink-city .toggle').click()
  const first=await sampled
  assert(first.early,'The list arrived before it was seen open without its script')
  assert.deepEqual(first.moves.length,1,'The Map page moved as the list filled: '+first.moves.join(' | '))
  const list=page.locator('dialog[open] .map-page .courses')
  // Each city's own course, this one marked, then the community's.
  assert.deepEqual(await list.locator('[data-city]').evaluateAll(l=>l.map(b=>[b.querySelector('.name').textContent,b.getAttribute('aria-checked')])),
    [['Manhattan','false'],['Sunset City','true']])
  await list.getByText('None yet').waitFor()
  await shot('courses-desktop-list')
  // Opened from play, Escape goes back to play.
  await page.keyboard.press('Escape')
  await list.waitFor({state:'hidden'})
  await playing('Escape on the Map page')

  // Make a course: the Course Builder, with the course on the bench. It is
  // made in the city it was opened from, so the course's pill steps aside.
  await page.locator('.ink-city .toggle').click()
  await page.locator('dialog[open] .map-page [data-act="make"]').click()
  await page.locator('.ink-maker').waitFor()
  assert(await page.locator('.ink-city').isHidden(),'The city list shows in the maker')
  // Publish waits for a finished test run: its tip says so, and so does a press.
  const publish=page.locator('.ink-maker [data-act="share"]')
  assert.equal((await publish.textContent()).trim(),'Publish')
  assert.equal(await publish.getAttribute('data-tip'),'Finish a Try it run first')
  await publish.hover()
  assert.equal(await publish.evaluate(e=>getComputedStyle(e,'::after').content),'"Finish a Try it run first"')
  await shot('courses-desktop-maker')
  await publish.click()
  await page.locator('.ink-maker .note.on',{hasText:'Finish a Try it run first'}).waitFor()
  assert.equal(await page.locator('dialog[open]').count(),0)

  // Try it: a ticket for this course as the run begins, then the run.
  await page.locator('.ink-maker [data-act="try"]').click()
  await page.locator('.ink-maker').waitFor({state:'hidden'})
  for(let i=0;i<100&&!posts(calls,'/race/start').some(c=>c.body.code===made.code&&c.status===200);i++)await page.waitForTimeout(50)
  assert(posts(calls,'/race/start').some(c=>c.body.code===made.code&&c.status===200),'No ticket asked for the test run')
  await frames(3)
  const {fastest}=floors(made)
  // Off the start, the clock running, then each orb in turn, a leg's floor
  // and more after the last, from outside it to its middle.
  await page.evaluate(start=>{
    study.draw({steps:1,blind:true,warp:[start.x+8,start.y-5,start.z+24],velocity:[0,0,0]})
  },made.start)
  await frames(2)
  await page.evaluate(({orbs,ticks,away})=>{
    orbs.forEach(({x,y,z},i)=>{
      for(let k=0;k<ticks[i];k++)study.draw({steps:1,blind:true,warp:[x,y-1,z+away],velocity:[0,0,0]})
      study.draw({steps:1,blind:true,warp:[x,y-1,z],velocity:[0,0,0]})
    })
    study.draw({steps:30,blind:true})
  },{orbs:made.orbs,ticks:fastest.map(f=>Math.round((f/100+1.5)*60)),away:RADIUS+20})
  const finish=page.locator('dialog.ink-course.finish[open]')
  await finish.waitFor()
  assert.match(await finish.locator('h2').textContent(),/^Cleared/)
  assert.deepEqual(await finish.locator('footer button span').allTextContents(),['Publish','Try again','Back to editing'])
  // Publish, closed unpublished: the finish again, not a held game.
  const card=page.locator('dialog.ink-course.publish[open]')
  await finish.locator('[data-act="publish"]').click()
  await card.locator('form:not([hidden])').waitFor()
  await card.locator('[data-act="close"]').click()
  await finish.waitFor()
  // Back to editing: Publish is open now.
  await finish.locator('[data-act="edit"]').click()
  await page.locator('.ink-maker').waitFor()
  await page.waitForFunction(()=>!document.querySelector('.ink-maker [data-act="share"]').dataset.tip)
  await publish.click()
  await card.locator('form:not([hidden])').waitFor()
  assert(await card.locator('.author').isVisible(),'No board name asked of a player with none')
  assert.match(await card.locator('form .lead').textContent(),/first on its leaderboard/)
  await shot('courses-desktop-publish')
  await card.locator('input[name="name"]').fill('Summit Hop')
  await card.locator('input[name="author"]').fill('Rook')
  await card.locator('[data-act="publish"]').click()
  await card.locator('[data-step="done"]:not([hidden])').waitFor()
  assert.equal(await card.locator('h2 .title').textContent(),'Published')
  const link=await card.locator('input.link').inputValue()
  const [,id]=link.match(/#c=1s\.[\w-]+&p=([0-9a-z]{8})$/)
  await shot('courses-desktop-published')
  // On the list with its maker's time first on its board, in one go.
  assert.deepEqual(sql.prepare('SELECT id,name,author_name,finishers,deleted FROM community_courses').all().map(r=>({...r})),
    [{id,name:'Summit Hop',author_name:'Rook',finishers:1,deleted:0}])
  assert.deepEqual(sql.prepare("SELECT name FROM race_times WHERE route=? AND board='all'").all('c-'+id).map(r=>r.name),['Rook'])
  // The bench is cleared for the next course.
  assert.equal(await page.evaluate(()=>localStorage.getItem('swing-course-bench-sunset')),null)
  // Play course: out of the maker, racing the published course.
  await card.locator('[data-act="play"]').click()
  await playing('Play course')
  assert.equal(await name(),'Summit Hop')
  assert.match(await page.evaluate(()=>location.hash),new RegExp('&p='+id+'$'))
  // Its author finds its page again on the pause card; closed, back to the city.
  await page.keyboard.press('Escape')
  await page.locator('[data-do="ownCourse"]').click()
  await card.locator('[data-step="done"]:not([hidden])').waitFor()
  await page.keyboard.press('Escape')
  await playing('Closing the published page')
  assert.equal(await name(),'Sunset City')
  assert.equal(await page.evaluate(()=>location.hash),'')
  // The list has it, with its author and city, finished once.
  await page.locator('.ink-city .toggle').click()
  const row=list.locator(`[data-course="${id}"]`)
  await row.waitFor()
  assert.deepEqual(await row.locator('.name,.by,.count').allTextContents(),['Summit Hop','Rook · Sunset City','1 finished'])
  assert.match(await row.locator('.best').textContent(),/^Best \d+:\d\d\.\d\d$/)
  await row.click()
  // The title card names the course chosen, and the city's own on the way back.
  const title=words=>page.waitForFunction(words=>{
    const card=document.querySelector('.ink-route:not([hidden]) .hint:not([hidden]) .city')
    return card?.textContent===words
  },words)
  await title('Summit Hop')
  await shot('courses-desktop-title')
  await playing('A course from the list')
  assert.equal(await name(),'Summit Hop')
  await page.locator('.ink-city .toggle').click()
  await list.locator('[data-city="sunset"]').click()
  await title('Sunset City')
  await playing('The city from the list')
  await page.locator('.ink-city .toggle').click()
  await row.click()
  await title('Summit Hop')
  await playing('The course again')
  // Its page has no way to delete it: closed, the city's own race again.
  await page.keyboard.press('Escape')
  await page.locator('[data-do="ownCourse"]').click()
  await card.locator('[data-step="done"]:not([hidden])').waitFor()
  assert.deepEqual(await card.locator('[data-step="done"] footer button span').allTextContents(),['Play course','Back to the city'])
  await shot('courses-desktop-page')
  await card.locator('[data-act="home"]').click()
  await playing('Back to the city')
  assert.equal(await name(),'Sunset City')
  assert.deepEqual(sql.prepare('SELECT deleted FROM community_courses').all().map(r=>r.deleted),[0])
  // The next course starts afresh, and the maker's way out works.
  await page.locator('.ink-city .toggle').click()
  await page.locator('dialog[open] .map-page [data-act="make"]').click()
  await page.locator('.ink-maker').waitFor()
  assert.equal(await page.locator('.ink-maker .count').textContent(),'Set the start')
  // Enter with nothing to try places, as E does: round the player's own
  // middle, where they are. The next waits until they have flown on.
  // The middle is a metre up the figure, along its lean as it hovers.
  const body=await page.evaluate(()=>{const {position,quaternion}=study.game.actor.root
    return position.clone().set(0,1,0).applyQuaternion(quaternion).add(position).toArray()})
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>document.querySelector('.ink-maker .count').textContent==='0 / 30')
  const {start}=JSON.parse(await page.evaluate(()=>localStorage.getItem('swing-course-bench-sunset')))
  assert(['x','y','z'].every((k,i)=>Math.abs(start[k]-body[i])<.12),
    `The start is not on the player: ${JSON.stringify(start)} from ${body}`)
  await page.locator('.ink-maker .say:not(.wrong)',{hasText:'Fly on for orb 1'}).waitFor()
  await shot('courses-desktop-placed')
  await page.locator('.ink-maker [data-act="exit"]').click()
  await playing('Leaving the maker')
  await done()
  log('Courses: one list, the maker tried then published, raced, its page again')
  for(const size of [[390,844],[844,390]])await phone(size)
}

// A phone, upright and on its side: the pills, the list, the maker and
// Publish, with a test run already finished on the bench.
async function phone([w,h]){
  const {db}=database()
  const body=JSON.stringify({v:1,code:made.code})
  const {token}=await (await handler(new Request('http://localhost/race/start',{method:'POST',body,
    headers:{Origin:'http://localhost','Content-Type':'application/json','Content-Length':String(body.length)}}),{PLAY:db})).json()
  const {fastest,fastestRun}=floors(made),weight=fastest.map(f=>f+50),whole=weight.reduce((x,y)=>x+y)
  const time=Math.max(2000,fastestRun,whole)
  let sum=0
  const cleared={code:made.code,time,splits:weight.map(v=>Math.round(time*(sum+=v)/whole)),token,at:Date.now(),input:'touch',physics:'2.6'}
  const game=await visit({env:{PLAY:db},touch:true,size:[w,h],storage:{'swing-course-bench-sunset':JSON.stringify({...bench,cleared})}})
  const {page,shot,done,frames}=game
  const at=`${w}x${h}`
  await page.locator('.ink-city.on .toggle').waitFor()
  await pill.apart(game,at+' summit',['.ink-city .toggle .chip'],[...pill.hud,...pill.thumbs])
  await shot(`courses-${at}-pills`)
  await slow(page)
  const sampled=steady(page)
  await page.locator('.ink-city .toggle').tap()
  const first=await sampled
  assert.deepEqual(first.moves.length,1,at+': the Map page moved as the list filled: '+first.moves.join(' | '))
  await placed(page,at+': the Map page')
  await shot(`courses-${at}-list`)
  await page.locator('dialog[open] .map-page [data-act="make"]').tap()
  await page.locator('.ink-maker').waitFor()
  assert(await page.locator('.ink-city').isHidden(),at+': the city list shows in the maker')
  await frames(3)
  await shot(`courses-${at}-maker`)
  await page.locator('.ink-maker [data-act="share"]').tap()
  const card=page.locator('dialog.ink-course.publish[open]')
  await card.locator('form:not([hidden])').waitFor()
  await shot(`courses-${at}-publish`)
  await card.locator('input[name="name"]').fill('Summit Hop')
  await card.locator('input[name="author"]').fill('Rook')
  await card.locator('[data-act="publish"]').tap()
  await card.locator('[data-step="done"]:not([hidden])').waitFor()
  await page.evaluate(()=>document.activeElement?.blur())
  await shot(`courses-${at}-published`)
  await card.locator('[data-act="home"]').tap()
  await card.waitFor({state:'hidden'})
  assert.equal(await page.locator('.ink-maker').isHidden(),true)
  // The page the maker was opened from closed behind it.
  await page.locator('.ink-city .toggle').waitFor()
  assert.equal(await page.locator('dialog[open]').count(),0,at+': the Map page is still open after the maker')
  await done()
  log(`Courses on a ${at} phone: the pills, the list, the maker and Publish`)
}

// The count of who is playing goes with the desktop and touch runs.
const all={desktop:async()=>{await desktop();await liveDesktop()},outage,local,touch:async()=>{await touch();await liveTouch()},gamepad,quiet,courses}
try{
  for(const name of only?only.split(','):Object.keys(all))await all[name]()
  log('Race checks passed')
}catch(error){
  console.error(error)
  if(current){
    console.error('Page errors:',current.errors)
    console.error('Requests:',current.calls.map(c=>c.method+' '+c.path+' '+c.status).join(', '))
    await current.page.screenshot({path:join(shots,'failure.png')}).catch(()=>{})
  }
  process.exitCode=1
}finally{
  await Promise.race([browser.close(),new Promise(resolve=>setTimeout(resolve,10000))])
}
process.exit()

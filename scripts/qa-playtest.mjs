// Full QA playtest sweep against the capture build (out/capture):
// loading eyes, third/first-person crime combat, subway walk-in,
// landmark walk-in, customizer + Dev anim lab, progression.
// Screenshots land in out/qa-playtest/. Exit 1 on any failed check.
//
//   npx vite build --mode capture && node scripts/qa-playtest.mjs
import {chromium} from 'playwright-core'
import {existsSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join,extname} from 'node:path'
import {homedir} from 'node:os'

const root = resolve(process.env.QA_BUILD||'out/capture')
const dest = resolve(process.env.QA_SHOTS||'out/qa-playtest')
mkdirSync(dest,{recursive:true})
const cache = join(homedir(),'.cache/ms-playwright')
const executablePath = process.env.CHROME || (existsSync(cache) &&
  readdirSync(cache).filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
    .flatMap(n=>[join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell'),
      join(cache,n,'chrome-linux/headless_shell')])
    .find(existsSync)) || undefined
const browser = await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader','--enable-webgl']})
const results = []
const check = (name,ok,detail='') => {
  results.push({name,ok:!!ok,detail})
  console.log(JSON.stringify({check:name,ok:!!ok,detail}))
}
try {
  const page = await browser.newPage({viewport:{width:800,height:450},
    serviceWorkers:'block'})
  const errors = []
  page.on('pageerror',e=>errors.push('pageerror: '+e.message))
  page.on('console',m=>{ if (m.type()==='error') {
    if (/GL Driver Message|Failed to load resource|texSubImage2D|KHR_parallel_shader_compile/.test(m.text())) return
    errors.push('console: '+m.text().slice(0,300)) } })
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    const path = resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname)
    if (url.origin!=='http://localhost'||!path.startsWith(root+'/')||!existsSync(path))
      return route.abort()
    const type = {'.html':'text/html','.js':'application/javascript','.css':'text/css',
      '.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg',
      '.webp':'image/webp','.png':'image/png'}[extname(path)]
    return route.fulfill({path,contentType:type||'application/octet-stream'})
  })
  const shot = async name => {
    const png = await page.evaluate(()=>{
      window.study?.draw({steps:2})
      return document.querySelector('#scene').toDataURL().split(',')[1]})
    writeFileSync(join(dest,name+'.png'),Buffer.from(png,'base64'))
  }
  const domShot = name => page.screenshot({path:join(dest,name+'.png'),timeout:180000})

  // --- Route 1: loading eyes -------------------------------------
  await page.addInitScript(()=>{
    window.__qaEyes={percents:[],eyesOut:null,done:null,t0:performance.now()}
    const arm=()=>new MutationObserver(()=>{
      const d=document.getElementById('dawn'); if(!d) return
      const pct=document.getElementById('dawn-percent')?.textContent
      if(pct) window.__qaEyes.percents.push(parseInt(pct))
      if(d.classList.contains('eyes-out')&&!window.__qaEyes.eyesOut)
        window.__qaEyes.eyesOut=performance.now()-window.__qaEyes.t0
      if((d.classList.contains('done')||d.classList.contains('ready'))&&!window.__qaEyes.done)
        window.__qaEyes.done=performance.now()-window.__qaEyes.t0
    }).observe(document.documentElement,{subtree:true,attributes:true,
      attributeFilter:['class'],childList:true,characterData:true})
    if(document.documentElement)arm()
    else addEventListener('DOMContentLoaded',arm)
  })
  // Realtime load first: proof mode hides the dawn screen, so the
  // Eyes Open transition only runs on the player path.
  await page.goto('http://localhost/?quality=low')
  const percents=[]; let eyesOutAt=null, doneAt=null; const t0=Date.now()
  for(let i=0;i<240;i++){
    const st=await page.evaluate(()=>({pct:document.getElementById('dawn-percent')?.textContent,
      cls:document.getElementById('dawn')?.className})).catch(()=>null)
    if(st?.pct) percents.push(parseInt(st.pct))
    if(i===2) await domShot('01-loading-eyes')
    if(st?.cls?.includes('eyes-out')&&!eyesOutAt){eyesOutAt=Date.now()-t0;await domShot('02-eyes-opening')}
    if(st?.cls?.includes('done')){doneAt=Date.now()-t0;break}
    if(st?.cls?.includes('error')) break
    await page.waitForTimeout(2000)
  }
  const mono = percents.every((v,i)=>i===0||v>=percents[i-1])
  check('loading: percent monotonic',mono&&percents.length>2,[...new Set(percents)].join(','))
  check('loading: eyes-out fired',!!eyesOutAt,Math.round((eyesOutAt||0)/1000)+'s')
  check('loading: dawn done',!!doneAt,Math.round((doneAt||0)/1000)+'s')
  await page.waitForTimeout(2000)
  await domShot('03-loaded-realtime')
  // --- Route 7: pause, Dev mode, anim lab, customizer, map -------
  await page.keyboard.press('Escape')
  await page.waitForTimeout(900)
  await domShot('11-pause-menu')
  const pauseText = await page.evaluate(()=>document.body.innerText.slice(0,600))
  check('pause: menu opens',/Paused|Customizer/i.test(pauseText),
    pauseText.replace(/\n/g,' ').slice(0,160))
  const devBtn = page.locator('[data-do="toggleDevMode"]')
  if(await devBtn.count()){
    await devBtn.first().click(); await page.waitForTimeout(500)
    const animBtn = page.locator('[data-do="cycleAnimLab"]')
    const labels=[]
    for(let i=0;i<3;i++){
      labels.push(await animBtn.first().innerText().catch(()=>'(hidden)'))
      await animBtn.first().click().catch(()=>{})
      await page.waitForTimeout(400)
    }
    console.log('anim lab labels',labels)
    check('dev: anim lab cycles 3 sources',
      new Set(labels.map(s=>s.replace(/\s/g,''))).size===3,labels.join(' | '))
    await domShot('12-pause-dev-animlab')
  } else check('dev: toggle present',false,'no toggleDevMode button')
  const entryBtn = page.locator('[data-panel="entry"]')
  if(await entryBtn.count()){
    await entryBtn.first().click(); await page.waitForTimeout(1200)
    const cz = await page.evaluate(()=>({
      cards:document.querySelectorAll('[data-outfit]').length,
      text:document.body.innerText.slice(0,400)}))
    console.log('customizer',JSON.stringify(cz))
    check('customizer: outfit cards render (Dev set visible)',cz.cards>10,
      'cards='+cz.cards)
    await domShot('13-customizer-dev')
    const card = page.locator('[data-outfit]').nth(3)
    await card.click().catch(()=>{}); await page.waitForTimeout(900)
    await domShot('14-customizer-picked')
    const worn = await page.evaluate(()=>
      document.querySelector('[data-outfit][aria-pressed="true"]')
        ?.getAttribute('data-outfit'))
    check('customizer: picking a suit marks it worn',!!worn,''+worn)
  } else check('customizer: entry present',false,'no entry button')
  await page.keyboard.press('Escape'); await page.waitForTimeout(600)
  await page.keyboard.press('Escape'); await page.waitForTimeout(600)
  await page.keyboard.press('KeyN'); await page.waitForTimeout(1200)
  // The district tracker is canvas-drawn (atlas.js tracker()), so
  // verify the atlas shell in DOM and the tracker in the screenshot.
  const mapState = await page.evaluate(()=>({
    text:document.body.innerText,
    canvases:[...document.querySelectorAll('canvas')]
      .map(c=>[c.width,c.height]).filter(([w,h])=>w>300&&h>200)}))
  await domShot('15-atlas-map')
  check('atlas: map opens (tracker canvas drawn)',
    /SUNSET CITY/.test(mapState.text)&&mapState.canvases.length>0,
    JSON.stringify(mapState.canvases))

  await page.goto('http://localhost/?proof')
  await page.waitForFunction(()=>window.study||document.querySelector('#dawn.error'),{},{timeout:600000})
  const boot = await page.evaluate(()=>({
    places:window.study.game.expansion.places.length,
    buildings:window.study.game.expansion.interiors.buildings.map(b=>b.name),
    entrances:window.study.game.expansion.subway.entrances.length,
    items:window.study.game.expansion.progress.items.length,
    level:window.study.game.expansion.progress.progression.level}))
  console.log('boot',JSON.stringify(boot))
  check('boot: 5 landmark interiors',boot.buildings.length===5,boot.buildings.join('|'))
  check('boot: subway entrances',boot.entrances>=5,''+boot.entrances)
  check('boot: progression collectibles placed',boot.items>0,''+boot.items)

  // Bot helper (in page): fight the live encounter for up to N game
  // seconds, closing on the nearest enemy and attacking/webbing.
  // Aim and movement are recomputed every tick (the old 0.5s-stale
  // chunks chased enemies across the map and landed 0 FP kills);
  // the body yaw is left to the motor, as a real player's is -- the
  // soft lock must read the lens, not the feet.
  const fight = seconds => page.evaluate(async secs=>{
    const g=window.study.game, ex=g.expansion, c=ex.combat, motor=g.motor
    const startKills=c.kills, startStyle=c.style
    let hurt0=ex.health.hp, lockSeen=false, maxCentre=0
    const centre=c.encounter?{x:c.encounter.x,z:c.encounter.z}:null
    for(let i=0;i<secs*60&&c.encounter;i++){
      const p=motor.position
      const target=c.enemies.filter(e=>e.hp>0)
        .sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0]
      const input={x:0,y:0}
      if(target){
        const dx=target.x-p.x,dz=target.z-p.z,dist=Math.hypot(dx,dz)
        // Aim the camera at the target through the look input
        // (assigning lens.yaw is overwritten by lens.update; the
        // old bot ran north into the river while aiming nowhere).
        const wantYaw=Math.atan2(-dx,-dz)
        let turn=wantYaw-g.lens.yaw
        turn=Math.atan2(Math.sin(turn),Math.cos(turn))
        input.dx=turn; input.dy=.02-g.lens.pitch
        if(dist>2.2){ // move input is camera-relative
          const yaw=wantYaw, fx=-Math.sin(yaw),fz=-Math.cos(yaw)
          const rx=Math.cos(yaw),rz=-Math.sin(yaw)
          input.y=(dx*fx+dz*fz)/dist; input.x=(dx*rx+dz*rz)/dist
          input.sprint=dist>8
        }
        if(i%20===0&&dist<14){input.attack=true;input.attackDown=true}
        if(i%150===75&&dist>=3&&dist<15){input.webShot=true;input.webDown=true}
      }
      window.study.draw({ticks:[input],blind:true})
      if(c.lockedTarget)lockSeen=true
      if(centre)for(const e of c.enemies)if(e.hp>0)
        maxCentre=Math.max(maxCentre,Math.hypot(e.x-centre.x,e.z-centre.z))
    }
    return {encounter:!!c.encounter,kills:c.kills-startKills,lockSeen,
      maxCentre:+maxCentre.toFixed(1),
      style:c.style,styleGained:c.style-startStyle,combo:c.combo,
      focus:Math.round(c.focus),hp:ex.health.hp,hurt:hurt0-ex.health.hp,
      enemies:c.enemies.filter(e=>e.hp>0).length,
      xp:ex.progress.progression.xp,level:ex.progress.progression.level,
      pos:motor.position.toArray().map(v=>+v.toFixed(1))}
  },seconds)

  // --- Route 2: third-person crime combat ------------------------
  const spawn = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion, motor=g.motor
    // Fight on the Grand Central plaza: flat street level, room to
    // brawl inside the leash. (The default spawn is a rooftop; the
    // old bot chased the gang off it into the river.)
    window.study.draw({reset:true,warp:[175,-19.05,-704],heading:Math.PI,
      view:{yaw:0,pitch:.08,zoom:5},steps:30})
    ex.combat.clear()
    ex.combat.revealed=true; ex.progress.revealed=true
    ex.combat.spawnNow({x:175,y:-19.05,z:-720},'mugging')
    window.study.draw({steps:30,blind:true})
    return {encounter:ex.combat.encounter?.type,
      enemies:ex.combat.enemies.length,pos:motor.position.toArray()}
  })
  console.log('spawn',JSON.stringify(spawn))
  check('combat TP: crime spawned',spawn.enemies>0,JSON.stringify(spawn))
  await shot('03-combat-tp-start')
  // Segmented so the fight screenshot lands mid-brawl (lock marker
  // up), not after the encounter has already cleared.
  const tpA = await fight(12); await shot('04-combat-tp-fight')
  const tpB = await fight(40)
  const tp = {...tpB,kills:tpA.kills+tpB.kills,
    lockSeen:tpA.lockSeen||tpB.lockSeen,
    maxCentre:Math.max(tpA.maxCentre,tpB.maxCentre)}
  console.log('tp fight',JSON.stringify(tp))
  check('combat TP: bot landed hits (style>0)',tp.style>0||tp.kills>0,
    `style=${tp.style} kills=${tp.kills}`)
  check('combat TP: soft lock acquired, enemies leashed',
    tp.lockSeen&&tp.maxCentre<42,
    `lock=${tp.lockSeen} maxCentre=${tp.maxCentre}`)
  check('combat TP: player survived route',tp.hp>0,'hp='+tp.hp)

  // --- Route 3: first-person combat ------------------------------
  const fp0 = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion
    // Fresh encounter on the plaza in front of the player.
    window.study.draw({reset:true,warp:[175,-19.05,-704],heading:Math.PI,
      view:{yaw:0,pitch:.08,zoom:5},steps:30})
    ex.combat.clear()
    ex.combat.spawnNow({x:175,y:-19.05,z:-720},'robbery')
    window.study.draw({steps:30,blind:true})
    ex.settings.set('view','first'); g.lens.setView('first')
    const rec=window.study.draw({steps:90})
    return {view:rec.view,blend:rec.viewBlend,near:rec.near,
      enemies:ex.combat.enemies.filter(e=>e.hp>0).length}
  })
  console.log('fp',JSON.stringify(fp0))
  check('combat FP: view is first',fp0.view==='first'&&fp0.blend>.9,
    JSON.stringify(fp0))
  await shot('05-combat-fp-start')
  const fpA = await fight(9); await shot('06-combat-fp-fight')
  const fpB = await fight(55)
  const fp = {...fpB,kills:fpA.kills+fpB.kills,
    lockSeen:fpA.lockSeen||fpB.lockSeen,
    maxCentre:Math.max(fpA.maxCentre,fpB.maxCentre)}
  console.log('fp fight',JSON.stringify(fp))
  check('combat FP: bot kills with lens aim (was 0)',fp.kills>0,
    `kills=${fp.kills} style=${fp.style} encounter=${fp.encounter}`)
  check('combat FP: soft lock acquired, enemies leashed',
    fp.lockSeen&&fp.maxCentre<42,
    `lock=${fp.lockSeen} maxCentre=${fp.maxCentre}`)
  const back = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion
    ex.settings.set('view','third'); g.lens.setView('third')
    const rec=window.study.draw({steps:90})
    return {view:rec.view,blend:rec.viewBlend}
  })
  check('view: back to third',back.view==='third'&&back.blend<.1,JSON.stringify(back))

  // --- Route 4: progression (XP, collectible, HUD) ---------------
  const prog = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion, pr=ex.progress
    const before={xp:pr.progression.xp,level:pr.progression.level,
      collected:pr.items.filter(i=>i.done).length}
    const item=pr.items.find(i=>!i.done&&i.kind==='backpack')||pr.items[0]
    window.study.draw({warp:[item.x,item.y,item.z],steps:90,blind:true})
    const after={xp:pr.progression.xp,level:pr.progression.level,
      collected:pr.items.filter(i=>i.done).length,
      tracker:pr.tracker(),next:pr.progression.nextUnlock}
    const hud=[...document.querySelectorAll('div')]
      .map(d=>d.textContent).filter(t=>/LV|LEVEL|XP/i.test(t)&&t.length<160)
    return {before,after,item:{kind:item.kind,district:item.district},
      hud:hud.slice(0,4)}
  })
  console.log('progression',JSON.stringify(prog))
  check('progression: backpack collected on touch',
    prog.after.collected>prog.before.collected,JSON.stringify(prog.item))
  check('progression: XP recorded',prog.after.xp>prog.before.xp,
    `${prog.before.xp} -> ${prog.after.xp}`)
  check('progression: tracker rows',prog.after.tracker.length>=5,
    prog.after.tracker.map(r=>r.id).join(','))
  await shot('07-progression-backpack')

  // --- Route 5: subway walk-in -----------------------------------
  const sub = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion, s=ex.subway
    const audit=s.auditEntrances(.25)
    const net=s.net, c=Math.cos(net.yaw), sn=Math.sin(net.yaw)
    const at=(u,v,y)=>[net.x+c*u+sn*v,y,net.z-sn*u+c*v]
    const faceMinusV=Math.atan2(sn,c)
    window.study.draw({reset:true,warp:at(0,42,-19.05),heading:0,
      view:{yaw:faceMinusV,pitch:.05,zoom:4.5},steps:5})
    const startY=g.motor.position.y
    window.study.draw({steps:60*8,input:{y:1},blind:true})
    const rec=window.study.draw({steps:25})
    return {auditValid:audit.every(r=>r.valid),
      audit:audit.map(r=>({name:r.name,valid:r.valid})),
      startY:+startY.toFixed(2),endY:+rec.position[1].toFixed(2),
      pos:rec.position.map(v=>+v.toFixed(1)),calls:rec.calls}
  })
  console.log('subway',JSON.stringify(sub))
  check('subway: all entrances flush on pavement',sub.auditValid,
    JSON.stringify(sub.audit))
  check('subway: walked down into station',sub.endY<sub.startY-3,
    `${sub.startY} -> ${sub.endY}`)
  await shot('08-subway-walkin')
  const plat = await page.evaluate(()=>{
    const s=window.study.game.expansion.subway, net=s.net
    const c=Math.cos(net.yaw), sn=Math.sin(net.yaw)
    const at=(u,v,y)=>[net.x+c*u+sn*v,y,net.z-sn*u+c*v]
    const rec=window.study.draw({reset:true,warp:at(-34,7.6,-30.4),
      heading:0,view:{yaw:Math.atan2(-c,sn),pitch:.05,zoom:4.5},steps:40})
    return {pos:rec.position.map(v=>+v.toFixed(1)),calls:rec.calls,
      triangles:rec.triangles}
  })
  console.log('platform',JSON.stringify(plat))
  check('subway: platform renders',plat.calls>10,JSON.stringify(plat))
  await shot('09-subway-platform')
  // Pit probe: dropping beside each entrance must land on pavement
  // or stairs, never in a void under the city.
  const pits = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion, out=[]
    for(const e of ex.subway.entrances){
      for(const [ox,oz] of [[6,6],[-6,6],[6,-6],[-6,-6],[10,0],[-10,0],[0,10],[0,-10]]){
        window.study.draw({reset:true,warp:[e.x+ox,-19.05,e.z+oz],steps:90,blind:true})
        out.push({name:e.name,ox,oz,y:+g.motor.position.y.toFixed(1)})
      }
    }
    return out
  })
  console.log('pits',JSON.stringify(pits))
  const deep=pits.filter(p=>p.y<-31)
  check('subway: no void pits beside entrances',deep.length===0,
    deep.map(p=>`${p.name} ${p.ox},${p.oz} y=${p.y}`).join('; ')||'all landed >= -31')

  // --- Route 6: landmark walk-ins (all five) ---------------------
  const lms = await page.evaluate(()=>{
    const g=window.study.game, ex=g.expansion, out=[]
    for(const b of ex.interiors.buildings){
      const door=b.entry.streetDoor, leave=b.leave||door
      const yawTo=(from,to)=>Math.atan2(-(to.x-from.x),-(to.z-from.z))
      window.study.draw({reset:true,warp:[leave.x,leave.y??-19.05,leave.z],
        heading:0,view:{yaw:yawTo(leave,door),pitch:.05,zoom:5},steps:30})
      const target={x:b.cell.cx,z:b.cell.cz}
      let stuck=0,last=null
      for(let t=0;t<48;t++){
        const p=g.motor.position, dx=target.x-p.x, dz=target.z-p.z
        // Stop once well inside: props block the exact centre and
        // sprinting on exits the far wall.
        const c0=Math.cos(b.cell.yaw??0),s0=Math.sin(b.cell.yaw??0)
        if(Math.abs(dx*c0-dz*s0)<b.cell.W/2-2&&
          Math.abs(dx*s0+dz*c0)<b.cell.D/2-2) break
        if(last&&Math.hypot(p.x-last.x,p.z-last.z)<.05)stuck++;else stuck=0
        last={x:p.x,z:p.z}
        g.lens.yaw=Math.atan2(-dx,-dz)
        const input={y:1,sprint:true}
        if(stuck>=3){input.x=stuck%2?1:-1;input.jump=stuck>5}
        window.study.draw({steps:30,input,blind:true})
      }
      const p=g.motor.position
      const c=Math.cos(b.cell.yaw??0),sn=Math.sin(b.cell.yaw??0)
      const dx=p.x-b.cell.cx,dz=p.z-b.cell.cz
      const u=dx*c-dz*sn, v=dx*sn+dz*c
      out.push({name:b.name,end:p.toArray().map(x=>+x.toFixed(1)),
        inside:Math.abs(u)<b.cell.W/2-1&&Math.abs(v)<b.cell.D/2-1,
        u:+u.toFixed(1),v:+v.toFixed(1),W:b.cell.W,D:b.cell.D})
    }
    return out
  })
  console.log('landmarks',JSON.stringify(lms))
  for(const lm of lms)
    check(`landmark: walked in from sidewalk (${lm.name})`,lm.inside,
      `u=${lm.u}/${lm.W} v=${lm.v}/${lm.D} end=${lm.end}`)
  await shot('10-landmark-inside')

  // --- Route 8: reserved landmark plaza dressing -----------------
  await page.waitForFunction(()=>
    window.study.game.expansion.landmarks.plaza.placed>0,
    {},{timeout:120000}).catch(()=>{})
  const plaza = await page.evaluate(()=>{
    const lm=window.study.game.expansion.landmarks
    // Stand south of the Grand Central plaza looking at the door:
    // medallion, flanking cart/newsstand clusters, clear door axis.
    window.study.draw({reset:true,warp:[192,-19.05,-702],heading:Math.PI,
      view:{yaw:.5,pitch:.1,zoom:7},steps:60})
    const gc=lm.plaza.placements.filter(p=>p.plaza==='grand-central')
    return {placed:lm.plaza.placed,total:lm.plaza.placements.length,
      gc:gc.length,doorAxisClear:gc.every(p=>Math.abs(p.x-175)>7),
      kinds:[...new Set(lm.plaza.placements.map(p=>p.kind))]}
  })
  console.log('plaza',JSON.stringify(plaza))
  check('plaza: sourced props placed on reserved plazas',
    plaza.placed===plaza.total&&plaza.total>=60,JSON.stringify(plaza))
  check('plaza: Grand Central door axis clear',plaza.doorAxisClear,
    'gc props='+plaza.gc)
  await shot('16-landmark-plaza-gc')
  const plaza2 = await page.evaluate(()=>{
    window.study.draw({reset:true,warp:[-414,-19.05,-705],heading:Math.PI,
      view:{yaw:.45,pitch:.12,zoom:6},steps:60})
    return true
  })
  await shot('17-landmark-plaza-nypl')

  check('no page/console errors',errors.length===0,errors.join(' ;; '))
} finally {
  await browser.close()
}
const failed = results.filter(r=>!r.ok)
console.log(`QA ${results.length-failed.length}/${results.length} checks passed`+
  (failed.length?'; FAILED: '+failed.map(r=>r.name).join(', '):''))
process.exit(failed.length?1:0)

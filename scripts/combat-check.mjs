// Combat playtest: a scripted bot fights every crime type through
// the real combat sim (no rendering), plus a surround/token check
// with an idle player. With --shots, also renders enemy kinds, tells
// and FP/TP fight frames in headless Chromium to out/combat/.
//
//   node scripts/combat-check.mjs [--shots] [--balance N]
// --balance runs each crime N times and prints averages (time, hurt,
// focus left, style, gadget/throw/finisher/heal use) for tuning.
import * as T from 'three'
import {createCombat,CRIMES} from '../src/expansion/combat.js'
import {STREET_Y} from '../src/expansion/streetlife.js'

const Y = STREET_Y + .15
function makeSim() {
  const motor = {position:new T.Vector3(0,Y,0),velocity:new T.Vector3(),
    yaw:0,action:{mode:'ground'}}
  const ctx = {scene:new T.Scene(),camera:new T.PerspectiveCamera()}
  let hp = 100, hurtTotal = 0
  const combat = createCombat(ctx,{motor,settings:{},
    hurt:amount=>{ hp-=amount; hurtTotal+=amount },
    heal:amount=>{ const r=Math.min(100-hp,amount); hp+=r; return r }})
  return {motor,combat,get hp(){return hp},get hurtTotal(){return hurtTotal}}
}
const alive = c => c.enemies.filter(e=>e.hp>0)
const nearest = (c,p) => alive(c).sort((a,b)=>
  Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0]

// Bot (core set): close on the nearest enemy, 3-hit combo, web
// shield/gunner, launcher shields/brutes, dodge tells into counter,
// finisher at full focus, heal when hurt. In a defend crime it
// prioritises the witness hunters, as a player who read the
// briefing would; witnessHp tracks the objective so a witness-down
// fail never counts as cleared.
function botFight(crimeKey,maxSeconds=240) {
  const sim = makeSim(), {motor,combat:c} = sim
  c.spawnNow({x:0,y:Y,z:14},crimeKey)
  let attackAt=0, webAt=2, dodgeAt=0, maxMeleeWindups=0, wavesSeen=1, t=0
  let launchAt=4, witnessHp=c.encounter?.witness?.hp ?? null
  for (; t<maxSeconds && c.encounter; t+=1/60) {
    const p=motor.position
    if (c.encounter?.witness) witnessHp=c.encounter.witness.hp
    const hunters=alive(c).filter(e=>e.huntsWitness)
      .sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-
        Math.hypot(b.x-p.x,b.z-p.z))
    const target=hunters[0] ?? nearest(c,p)
    wavesSeen=Math.max(wavesSeen,(c.encounter?.wave??0)+1)
    maxMeleeWindups=Math.max(maxMeleeWindups,c.enemies.filter(e=>
      e.hp>0&&e.kind!=='gunner'&&e.windupTarget!=='witness'&&
      (e.state==='windup'||e.state==='charge')).length)
    const input={}
    if (target) {
      const dx=target.x-p.x,dz=target.z-p.z,dist=Math.hypot(dx,dz)
      motor.yaw=Math.atan2(dx,dz)
      const want=dist>2.1?7.2:0
      motor.velocity.x+=(dx/Math.max(dist,.01)*want-motor.velocity.x)*.18
      motor.velocity.z+=(dz/Math.max(dist,.01)*want-motor.velocity.z)*.18
      const danger=c.enemies.some(e=>e.state==='windup'&&e.windup<.16&&
        Math.hypot(e.x-p.x,e.z-p.z)<6)
      if (danger&&t>dodgeAt) {
        input.dodge=true; dodgeAt=t+1.1
        motor.velocity.x+=-dz/Math.max(dist,.01)*7
        motor.velocity.z+=dx/Math.max(dist,.01)*7
      } else if (sim.hp<62&&c.focus>=50&&dist>2.2) {
        input.crouch=true; input.heavyDown=true
      } else if (c.focus>=100&&dist<5) {
        input.heavyDown=true; attackAt=t+.9
      } else if (t>=launchAt&&dist<3.2&&
          (target.kind==='shield'||target.kind==='brute')) {
        input.heavyDown=true; launchAt=t+6; attackAt=t+.7
      } else if (t>=webAt&&dist>3&&dist<15&&
          (target.kind==='shield'||target.kind==='gunner')) {
        input.webDown=true; webAt=t+2.6
      } else if (t>=attackAt&&(dist<5||dist<15)) {
        input.attackDown=true; input.attack=true
        attackAt=t+.36
      }
    }
    c.before(1/60,input,true)
    p.addScaledVector(motor.velocity,1/60); p.y=Y
    c.step(1/60,p,true)
    if (sim.hp<=0) break
  }
  return {crime:crimeKey,
    cleared:!c.encounter&&sim.hp>0&&(witnessHp===null||witnessHp>0),
    witnessHp,seconds:+t.toFixed(1),
    hp:Math.round(sim.hp),hurt:Math.round(sim.hurtTotal),kills:c.kills,
    waves:wavesSeen,maxMeleeWindups,focus:Math.round(c.focus),
    style:c.encounterStyle,styleBest:c.styleBest,...c.stats}
}

const PAGE = `<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#87a6c4}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as T from 'three'
import {createCombat} from '/src/expansion/combat.js'
import {STREET_Y} from '/src/expansion/streetlife.js'
const Y=STREET_Y+.15
const renderer=new T.WebGLRenderer({antialias:true})
renderer.setSize(1280,720); renderer.shadowMap.enabled=true
document.body.append(renderer.domElement)
const scene=new T.Scene(); scene.background=new T.Color(0x87a6c4)
scene.fog=new T.Fog(0x87a6c4,40,140)
const camera=new T.PerspectiveCamera(55,1280/720,.1,300)
scene.add(new T.HemisphereLight(0xcfe4ff,0x4a4238,1.15))
const sun=new T.DirectionalLight(0xffe3c0,2.2)
sun.position.set(18,30,12); sun.castShadow=true; scene.add(sun)
const ground=new T.Mesh(new T.PlaneGeometry(220,220),
  new T.MeshStandardMaterial({color:0x555b63,roughness:.95}))
ground.rotation.x=-Math.PI/2; ground.position.y=Y-.15
ground.receiveShadow=true; scene.add(ground)
for(let i=-4;i<=4;i++){ // street slabs + backdrop blocks for scale
  const slab=new T.Mesh(new T.BoxGeometry(9,.06,220),
    new T.MeshStandardMaterial({color:i%2?0x6a7078:0x60666e,roughness:.95}))
  slab.position.set(i*9.2,Y-.12,0); scene.add(slab)
  const block=new T.Mesh(new T.BoxGeometry(14,26+((i*37)%23),12),
    new T.MeshStandardMaterial({color:0x7d8896,roughness:.9}))
  block.position.set(i*17,Y+9,-34); scene.add(block)
}
const motor={position:new T.Vector3(0,Y,10),velocity:new T.Vector3(),
  yaw:Math.PI,action:{mode:'ground'}}
const settings={firstPerson:false,reducedShake:false,combatTutorial:false,
  set(k,v){this[k]=v}}
const combat=createCombat({scene,camera},{motor,settings,
  hurt:()=>{},heal:()=>0})
combat.spawnNow({x:0,y:Y,z:0},'armsDeal')
const step=(n,input={})=>{for(let i=0;i<n;i++){
  combat.before(1/60,input,true); combat.step(1/60,motor.position,true)}}
const place=(list)=>list.forEach(([kind,x,z,yaw])=>{
  const e=combat.enemies.find(o=>o.kind===kind)
  if(e){e.x=e.homeX=x;e.z=e.homeZ=z;e.yaw=yaw;e.state='chase'}})
const fresh=()=>{combat.clear();motor.velocity.set(0,0,0)
  motor.action.mode='ground';motor.action.wall=null
  combat.spawnNow({x:0,y:Y,z:0},'armsDeal')}
window.__shot=async name=>{
  if(name==='lineup'){
    motor.position.set(0,Y,26)
    place([['bat',-4.5,0,0],['gunner',-1.5,0,0],['shield',1.5,0,0],['brute',4.5,0,0]])
    step(30)
    camera.position.set(0,Y+2.1,8.5); camera.lookAt(0,Y+1.15,0)
  }else if(name==='tells-tp'||name==='tells-fp'){
    motor.position.set(0,Y,4.2); motor.yaw=Math.PI
    place([['bat',-1.8,1.6,0],['shield',1.9,1.8,0],['brute',0,-1.5,0],['gunner',5.5,-6,.6]])
    step(2)
    for(const e of combat.enemies){ // freeze mid-windup for the frame
      e.state='windup'; e.attackName=e.kind==='bat'?'bat':e.kind==='shield'?'bash':
        e.kind==='brute'?'slam':'shot'
      e.windup=e.windupTotal*.45
      if(e.tell)e.tell.material.color.setHex(e.kind==='shield'?0xffc46a:0xff2233)
    }
    combat.step(1/240,motor.position,true)
    if(name==='tells-tp'){camera.position.set(3.4,Y+3.1,9.5);camera.lookAt(0,Y+1.1,0)}
    else{camera.position.set(0,Y+1.62,4.2);camera.lookAt(0,Y+1.25,-2)}
  }else if(name==='fight-tp'){
    motor.position.set(0,Y,2.2); motor.yaw=Math.PI
    place([['bat',-1.6,.4,0],['shield',1.7,.6,0],['brute',.2,-2.4,0],['gunner',6,-7,.7]])
    for(const e of combat.enemies){e.cooldown=9}
    step(3,{attackDown:true,attack:true})
    step(9)
    camera.position.set(-3.6,Y+2.6,7.6); camera.lookAt(0,Y+1.1,0)
  }else if(name==='hook-tp'||name==='hook-fp'){
    fresh()
    motor.position.set(0,Y,3.4); motor.yaw=Math.PI
    place([['bat',-.8,1.2,0],['shield',1.6,-1,0],['brute',-.4,-4,0],['gunner',5.5,-8,.6]])
    for(const e of combat.enemies)e.cooldown=9
    // Jab, cross, hook: freeze on the hook strike + knockdown.
    step(2,{attackDown:true,attack:true}); step(16)
    step(2,{attackDown:true,attack:true}); step(18)
    step(2,{attackDown:true,attack:true}); step(16)
    if(name==='hook-tp'){camera.position.set(-3.8,Y+2.7,8.6);camera.lookAt(0,Y+1.2,0)}
    else{camera.position.set(0,Y+1.62,3.4);camera.lookAt(0,Y+1.5,-4)}
  }else if(name==='webshot'){
    fresh()
    motor.position.set(0,Y,5); motor.yaw=Math.PI
    place([['bat',-1.4,-2,0],['shield',1.2,-2.6,0],['brute',0,-4.6,0],['gunner',4.5,-7,.6]])
    for(const e of combat.enemies)e.cooldown=9
    step(2,{webDown:true}); step(4) // web strand + stuck shield
    camera.position.set(3.6,Y+2.8,8.8); camera.lookAt(0,Y+1,-2)
  }else if(name==='counter'){
    fresh()
    motor.position.set(0,Y,2.6); motor.yaw=Math.PI
    place([['bat',0,.6,0],['shield',2.2,-2,0],['brute',-2,-3.5,0],['gunner',5.5,-8,.6]])
    for(const e of combat.enemies)e.cooldown=9
    const bat=combat.enemies.find(e=>e.kind==='bat')
    bat.state='windup'; bat.attackName='bat'; bat.windup=bat.windupTotal=.12
    step(2,{dodge:true}); step(3)
    step(2,{attackDown:true,attack:true}); step(13) // counter strike
    camera.position.set(-4.2,Y+2.6,8.4); camera.lookAt(0,Y+1.2,-1)
  }else if(name==='tutorial-fp'){
    // First crime, first person, touch labels: tutorial prompt, big
    // tells/HUD plate, heavy double-! on the brute.
    fresh(); settings.firstPerson=true; settings.combatTutorial=false
    motor.position.set(0,Y,4.2); motor.yaw=Math.PI
    place([['bat',-1.8,1.6,0],['shield',1.9,1.8,0],['brute',0,-1.5,0],['gunner',5.5,-6,.6]])
    for(let i=0;i<40;i++){combat.before(1/60,{device:'touch'},true);
      combat.step(1/60,motor.position,true)}
    for(const e of combat.enemies){e.state='chase';e.cooldown=-1}
    combat.step(1/60,motor.position,true) // real windups: tells, textures
    for(const e of combat.enemies) if(e.state==='windup') e.windup=e.windupTotal*.5
    combat.step(1/240,motor.position,true)
    camera.position.set(0,Y+1.62,4.2); camera.lookAt(0,Y+1.25,-2)
    settings.firstPerson=false
  }else if(name==='touch'){
    // The real touch pad: buttons parsed from overlay.js, styled by
    // the real controls.css, icons from ink.js.
    combat.clear(); motor.position.set(0,Y,10)
    step(5)
    camera.position.set(0,Y+2.1,16); camera.lookAt(0,Y+1,0)
    if(!document.querySelector('.ink-controls')){
      const css=document.createElement('link'); css.rel='stylesheet'
      css.href='/src/game/input/controls.css'; document.head.append(css)
      const {icon,ring}=await import('/src/game/input/ink.js')
      const src=await (await fetch('/src/game/input/overlay.js')).text()
      // Plain string parsing: regex escapes do not survive the
      // template literal this page is built from.
      const roles=src.split("touch('").slice(1).map(part=>{
        const bits=part.split("'"); return [null,bits[0],bits[2],bits[4]]})
        .filter(r=>r[1]&&r[2])
      const root=document.createElement('div'); root.className='ink-controls touch'
      root.innerHTML='<div class="play"><div class="pad">'+
        '<div class="stick" aria-hidden="true">'+ring+'<i></i></div>'+
        roles.map(([,role,label,short])=>'<button data-hold="'+role+
          '" type="button" aria-label="'+label+'">'+ring+icon(role)+
          (short?'<span class="pad-label">'+short+'</span>':'')+'</button>').join('')+
        '</div></div>'
      document.body.append(root)
    }
  }else if(name==='knockdown'){
    motor.position.set(0,Y,3); motor.yaw=Math.PI
    place([['bat',-1.4,.8,0],['shield',1.8,1.2,0],['brute',0,-1.8,0],['gunner',6,-7,.7]])
    const bat=combat.enemies.find(e=>e.kind==='bat')
    bat.state='launched'; bat.vy=5.5; bat.vx=-3.5; bat.vz=-4; bat.spin=4
    const brute=combat.enemies.find(e=>e.kind==='brute')
    brute.state='knockdown'; brute.stagger=.8; brute.vx=1.5; brute.vz=-2
    step(16)
    camera.position.set(3.8,Y+2.4,7.8); camera.lookAt(0,Y+.9,0)
  }
  renderer.render(scene,camera)
}
window.__combatReady=true
</script>`

let failures=0
const balanceAt=process.argv.indexOf('--balance')
if (balanceAt>=0) {
  const runs=Math.max(1,+process.argv[balanceAt+1]||5)
  for (const key of Object.keys(CRIMES)) {
    const rs=Array.from({length:runs},()=>botFight(key))
    const avg=f=>+(rs.reduce((n,r)=>n+f(r),0)/runs).toFixed(1)
    console.log(JSON.stringify({crime:key,runs,
      cleared:rs.filter(r=>r.cleared).length+'/'+runs,
      seconds:avg(r=>r.seconds),hurt:avg(r=>r.hurt),hp:avg(r=>r.hp),
      ...(rs[0].witnessHp!==null
        ? {witnessHp:avg(r=>r.witnessHp)} : {}),
      focus:avg(r=>r.focus),style:Math.round(avg(r=>r.style)),
      webShots:avg(r=>r.webShots),perfectDodges:avg(r=>r.perfectDodges),
      finishers:avg(r=>r.finishers),heals:avg(r=>r.heals)}))
    if (rs.some(r=>!r.cleared)) failures++
  }
  console.log(failures?failures+' balance failures':'balance ok')
  process.exit(failures?1:0)
}
for (const key of Object.keys(CRIMES)) {
  const r=botFight(key)
  console.log(JSON.stringify(r))
  if (!r.cleared) { failures++; console.log('  FAIL: not cleared') }
  if (r.maxMeleeWindups>2) { failures++; console.log('  FAIL: token breach') }
}
// Idle player: group surrounds, tokens hold, gunner keeps its band.
{
  const sim=makeSim(), {motor,combat:c}=sim
  c.spawnNow({x:0,y:Y,z:6},'robbery')
  let maxMelee=0; const gunnerDists=[]
  for (let t=0;t<12;t+=1/60) {
    c.before(1/60,{},true); c.step(1/60,motor.position,true)
    maxMelee=Math.max(maxMelee,c.enemies.filter(e=>e.hp>0&&
      e.kind!=='gunner'&&e.state==='windup').length)
    const g=c.enemies.find(e=>e.kind==='gunner'&&e.hp>0)
    if (g&&t>4) gunnerDists.push(Math.hypot(g.x,g.z))
  }
  const slots=new Set(c.enemies.filter(e=>e.hp>0&&e.kind!=='gunner')
    .map(e=>e.slotIndex))
  gunnerDists.sort((a,b)=>a-b)
  const gunnerMedian=gunnerDists[Math.floor(gunnerDists.length/2)]||0
  console.log(JSON.stringify({idle:'robbery',maxMeleeWindups:maxMelee,
    distinctSlots:slots.size,gunnerMedian:+gunnerMedian.toFixed(1),
    hurt:Math.round(sim.hurtTotal)}))
  if (maxMelee>2||slots.size<3||gunnerMedian<7||gunnerMedian>18||sim.hurtTotal<=0) {
    failures++; console.log('  FAIL: surround/token/band')
  }
}
// FP/TP aim: the bot strafes (body yaw dragged sideways every tick,
// as the real motor's face(intent) does) and aims only with the lens.
// Targeting must follow the aim, not the body -- regression for the
// QA bot's 0-kill first-person fight.
for (const firstPerson of [true,false]) {
  const motor={position:new T.Vector3(0,Y,0),velocity:new T.Vector3(),
    yaw:Math.PI/2,action:{mode:'ground'}}
  let aimYaw=0
  const c=createCombat({scene:new T.Scene(),camera:new T.PerspectiveCamera()},
    {motor,settings:{firstPerson,combatTutorial:true,set(){}},
     hurt:()=>{},aim:()=>aimYaw})
  c.spawnNow({x:0,y:Y,z:7},'mugging')
  let lockSeen=false
  for (let i=0;i<60*45&&c.encounter;i++) {
    const p=motor.position, t=nearest(c,p)
    if (t) {
      aimYaw=Math.atan2(t.x-p.x,t.z-p.z)
      const dx=t.x-p.x,dz=t.z-p.z,d=Math.hypot(dx,dz)
      const want=d>2?6.5:0
      motor.velocity.x+=(dx/Math.max(d,.01)*want-motor.velocity.x)*.2
      motor.velocity.z+=(dz/Math.max(d,.01)*want-motor.velocity.z)*.2
    }
    const press=i%20===0
    c.before(1/60,{attackDown:press,attack:press,webDown:i%150===75},true)
    if (c.lockedTarget) lockSeen=true
    motor.yaw=aimYaw+Math.PI/2 // strafe intent re-faces the body
    motor.position.addScaledVector(motor.velocity,1/60); motor.position.y=Y
    c.step(1/60,motor.position,true)
  }
  console.log(JSON.stringify({aim:firstPerson?'fp':'tp',lockSeen,
    kills:c.kills,cleared:!c.encounter}))
  if (!lockSeen||c.kills===0) { failures++
    console.log('  FAIL: '+(firstPerson?'FP':'TP')+' aim lock/kills') }
  c.clear()
}
// Leash: kite to the edge, then leave -- the gang holds its turf.
{
  const sim=makeSim(), {motor,combat:c}=sim
  const step=(input={},n=1)=>{for(let i=0;i<n;i++){
    c.before(1/60,input,true); c.step(1/60,motor.position,true)}}
  c.spawnNow({x:0,y:Y,z:10},'robbery'); step({},60)
  motor.position.set(0,Y,38)
  let maxCentre=0
  for (let i=0;i<360;i++) { step({})
    for (const e of alive(c))
      maxCentre=Math.max(maxCentre,Math.hypot(e.x,e.z-10)) }
  motor.position.set(0,Y,140); step({},480)
  const homeMax=Math.max(...alive(c).map(e=>Math.hypot(e.x,e.z-10)),0)
  console.log(JSON.stringify({leash:'robbery',
    maxCentre:+maxCentre.toFixed(1),homeMax:+homeMax.toFixed(1),
    aggro:c.encounter?.aggro}))
  if (maxCentre>34||homeMax>40||c.encounter?.aggro) { failures++
    console.log('  FAIL: leash') }
  c.clear()
}
console.log(failures?failures+' failures':'combat sim ok')

if (process.argv.includes('--shots')) {
  const {chromium}=await import('playwright-core')
  const {createServer}=await import('node:http')
  const {readFileSync,mkdirSync}=await import('node:fs')
  const {join,extname}=await import('node:path')
  const {homedir}=await import('node:os')
  mkdirSync('out/combat',{recursive:true})
  const mime={'.js':'text/javascript','.html':'text/html','.json':'application/json','.css':'text/css'}
  const server=createServer((req,res)=>{
    const path=decodeURIComponent(new URL(req.url,'http://x').pathname)
    if (path==='/') { res.setHeader('content-type','text/html'); res.end(PAGE); return }
    try {
      const body=readFileSync(join(process.cwd(),path))
      res.setHeader('content-type',mime[extname(path)]||'application/octet-stream')
      res.end(body)
    } catch { res.statusCode=404; res.end() }
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const port=server.address().port
  const browser=await chromium.launch({
    executablePath:join(homedir(),'.cache/ms-playwright/chromium-1194/chrome-linux/chrome'),
    args:['--use-angle=swiftshader','--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader','--enable-webgl']})
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  page.on('pageerror',e=>console.log('PAGEERROR',String(e)))
  await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'load',timeout:60000})
  await page.waitForFunction(()=>window.__combatReady,{timeout:60000})
  for (const shot of ['lineup','tells-tp','tells-fp','fight-tp','knockdown','hook-tp','hook-fp','webshot','counter','tutorial-fp','touch']) {
    if (shot==='touch') await page.setViewportSize({width:844,height:390})
    await page.evaluate(name=>window.__shot(name),shot)
    await page.waitForTimeout(shot==='touch'?1000:350)
    await page.screenshot({path:`out/combat/${shot}.png`})
    console.log('wrote out/combat/'+shot+'.png')
  }
  await browser.close(); server.close()
}
process.exit(failures?1:0)


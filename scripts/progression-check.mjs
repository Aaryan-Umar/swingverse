// Progression playtest: a scripted sim over the real progression +
// combat + collectible world (no rendering), plus --shots renders
// backpack/photo/HUD/toast frames in headless Chromium to
// out/progression/.
//
//   node scripts/progression-check.mjs [--shots]
import * as T from 'three'
import {createProgression,xpForLevel,collectiblesFor} from '../src/progression.js'
import {createProgress} from '../src/expansion/progress.js'
import {createCombat} from '../src/expansion/combat.js'

let failures = 0
const check = (name,ok) => {
  console.log(JSON.stringify({check:name,ok:!!ok}))
  if (!ok) failures++
}
const memStore = () => {
  let value = null
  return {getItem:() => value,setItem:(k,v) => { value = v }}
}
// A fake roof everywhere, so collectibles snap like they do in game.
const roof = {dynamic:false,roof:true,player:true,tag:'building',
  minX:-4000,maxX:4000,minZ:-4000,maxZ:4000,maxY:24}
const geo = {query:(x0,z0,x1,z1,out) => { out.length = 0; out.push(roof); return out }}

// Sim: stop crimes with style, collect a district, level up, and
// confirm gadget charges grow and the record persists.
{
  const store = memStore()
  const prog = createProgression({city:'sunset',store})
  const motor = {position:new T.Vector3(150,-19.05,150),
    velocity:new T.Vector3(),yaw:0,action:{mode:'ground'},geo}
  const ctx = {scene:new T.Scene(),camera:new T.PerspectiveCamera(),island:false}
  const progress = createProgress(ctx,{motor})
  // Progress world has its own record; drive the shared one through
  // combat the way expansion/index.js wires it.
  const combat = createCombat(ctx,{motor,settings:{},hurt:()=>{},
    gadgets:base => prog.gadgetStats(base),
    onCrimeStopped:info => prog.crimeStopped(info)})
  check('base charges',combat.charges.impact === 3 && combat.charges.trip === 2)
  for (const [type,rank] of [['hideout','SSS'],['armsDeal','SS'],
      ['robbery','S'],['hideout','SSS']]) {
    const before = prog.xp
    prog.crimeStopped({type,styleRank:rank,x:150,z:150})
    check(`crime ${type}/${rank} pays`,prog.xp > before)
  }
  check('levelled past 4',prog.level >= 4)
  check('suit hook earned',prog.unlockKeys.includes('lvl4'))
  combat.refillGadgets()
  check('charges grew',combat.charges.impact >= 4 && combat.charges.trip >= 3)
  const downtown = collectiblesFor('sunset').filter(i => i.district === 'downtown')
  for (const item of downtown)
    item.kind === 'photo' ? prog.photo(item) : prog.collect(item)
  const row = prog.tracker().find(r => r.id === 'downtown')
  check('downtown complete',row.complete && row.crimes === 4)
  const reloaded = createProgression({city:'sunset',store})
  check('persisted',reloaded.xp === prog.xp && reloaded.level === prog.level)
  check('items placed',progress.items.length === collectiblesFor('sunset').length)
  console.log(JSON.stringify({level:prog.level,xp:prog.xp,
    title:prog.title,next:prog.nextUnlock,tracker:prog.tracker()}))
}
console.log(failures ? failures+' failures' : 'progression sim ok')

if (process.argv.includes('--shots')) {
  const {chromium} = await import('playwright-core')
  const {createServer} = await import('node:http')
  const {readFileSync,mkdirSync} = await import('node:fs')
  const {join,extname} = await import('node:path')
  const {homedir} = await import('node:os')
  mkdirSync('out/progression',{recursive:true})
  const PAGE = `<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#2b3350}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as T from 'three'
import {createProgress} from '/src/expansion/progress.js'
import {xpForLevel} from '/src/progression.js'
// Seed a mid-game record: level 6, some downtown progress.
localStorage.setItem('swing-progression',JSON.stringify({
  xp:xpForLevel(6)+40,crimes:{'sunset:downtown':3,'sunset:west-side':1},
  crimeTypes:{robbery:3,mugging:1},collected:[],photos:[],districtsDone:[]}))
const renderer=new T.WebGLRenderer({antialias:true})
renderer.setSize(1280,720); renderer.shadowMap.enabled=true
document.body.append(renderer.domElement)
const scene=new T.Scene(); scene.background=new T.Color(0x46557e)
scene.fog=new T.Fog(0x46557e,60,260)
const camera=new T.PerspectiveCamera(55,1280/720,.1,500)
scene.add(new T.HemisphereLight(0xcfe4ff,0x4a4238,1.15))
const sun=new T.DirectionalLight(0xffe3c0,2.2)
sun.position.set(30,50,20); sun.castShadow=true; scene.add(sun)
// Rooftop blocks around Downtown (150,150) at roof height 24.
const shapes=[]
for(let i=-3;i<=3;i++) for(let j=-3;j<=3;j++){
  const h=18+((i*7+j*13)%17+17)%17, w=34, d=34
  const x=150+i*46, z=150+j*46
  const block=new T.Mesh(new T.BoxGeometry(w,h,d),
    new T.MeshStandardMaterial({color:[0x7d8896,0x8a7d8f,0x6d7d8a][(i+j+9)%3],roughness:.9}))
  block.position.set(x,-19.2+h/2,z); block.castShadow=block.receiveShadow=true
  scene.add(block)
  shapes.push({dynamic:false,roof:true,player:true,tag:'building',
    minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2,maxY:-19.2+h})
}
const motor={position:new T.Vector3(150,8,150),velocity:new T.Vector3(),
  yaw:0,action:{mode:'ground'},
  geo:{query:(x0,z0,x1,z1,out)=>{out.length=0
    for(const s of shapes) if(s.maxX>=x0&&s.minX<=x1&&s.maxZ>=z0&&s.minZ<=z1) out.push(s)
    return out}}}
const progress=createProgress({scene,island:false},{motor})
progress.revealed=true
const pack=progress.items.find(i=>i.kind==='backpack'&&i.district==='downtown')
const photo=progress.items.find(i=>i.kind==='photo'&&i.district==='downtown')
let mode='backpack', t=0
window.__shot=name=>{
  mode=name
  if(name==='backpack'){motor.position.set(pack.x+7,pack.y+3.4,pack.z+9)}
  if(name==='photo'){motor.position.set(photo.x+9,photo.y+4.5,photo.z+11)}
  if(name==='collect'){
    motor.position.set(pack.x,pack.y+.2,pack.z)
    progress.step(1/60,motor.position,true)
    motor.position.set(pack.x+6,pack.y+3,pack.z+8)
  }
  if(name==='levelup'){
    progress.progression._setXp(xpForLevel(7)-30)
    progress.crimeStopped({type:'hideout',styleRank:'SSS',x:150,z:150})
    progress.paintHud()
    motor.position.set(photo.x+10,photo.y+5,photo.z+12)
  }
}
function frame(){
  requestAnimationFrame(frame); t+=1/60
  const target=mode==='photo'||mode==='levelup'?photo:pack
  camera.position.copy(motor.position)
  camera.lookAt(target.x,target.y+1,target.z)
  progress.step(1/60,motor.position,true)
  renderer.render(scene,camera)
}
frame()
window.__progressReady=true
</script>`
  const mime = {'.js':'text/javascript','.html':'text/html',
    '.json':'application/json','.css':'text/css'}
  const server = createServer((req,res) => {
    const path = decodeURIComponent(new URL(req.url,'http://x').pathname)
    if (path === '/') {
      res.setHeader('content-type','text/html'); res.end(PAGE); return
    }
    try {
      const body = readFileSync(join(process.cwd(),path))
      res.setHeader('content-type',mime[extname(path)] || 'application/octet-stream')
      res.end(body)
    } catch { res.statusCode = 404; res.end() }
  })
  await new Promise(r => server.listen(0,'127.0.0.1',r))
  const port = server.address().port
  const browser = await chromium.launch({
    executablePath:join(homedir(),
      '.cache/ms-playwright/chromium-1194/chrome-linux/chrome'),
    args:['--use-angle=swiftshader','--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader','--enable-webgl']})
  const page = await browser.newPage({viewport:{width:1280,height:720}})
  page.on('pageerror',e => console.log('PAGEERROR',String(e)))
  await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'load',timeout:60000})
  await page.waitForFunction(() => window.__progressReady,{timeout:60000})
  for (const shot of ['backpack','photo','collect','levelup']) {
    await page.evaluate(name => window.__shot(name),shot)
    await page.waitForTimeout(700)
    await page.screenshot({path:`out/progression/${shot}.png`})
    console.log('wrote out/progression/'+shot+'.png')
  }
  await browser.close(); server.close()
}
process.exit(failures ? 1 : 0)

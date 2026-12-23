// Underground verification: serve the capture build, read where the
// subway placed itself, walk in through an entrance, and screenshot
// the entrance, mezzanine, platform and tunnel. Run after
// `npx vite build --mode capture`.
import {chromium} from 'playwright-core'
import {existsSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join,extname} from 'node:path'
import {homedir} from 'node:os'

const root = resolve('out/capture')
const dest = resolve('out/shots-subway')
mkdirSync(dest,{recursive:true})
const cache = join(homedir(),'.cache/ms-playwright')
const executablePath = process.env.CHROME || (existsSync(cache) &&
  readdirSync(cache).filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
    .map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell'))
    .find(existsSync)) || undefined
const browser = await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
try {
  const page = await browser.newPage({viewport:{width:960,height:540},serviceWorkers:'block'})
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if (m.type()==='error'||m.type()==='warning') {errors.push(m.text()); console.log('console',m.type(),m.text().slice(0,500))} })
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    const path = resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname)
    if (url.origin!=='http://localhost'||!path.startsWith(root+'/')||!existsSync(path))
      return route.abort()
    const type = {'.html':'text/html','.js':'application/javascript','.css':'text/css',
      '.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg'}[extname(path)]
    return route.fulfill({path,contentType:type||'application/octet-stream'})
  })
  await page.goto('http://localhost/?proof')
  await page.waitForFunction(()=>window.study||document.querySelector('#dawn.error'),
    {},{timeout:180000})
  console.log('page state',await page.evaluate(()=>({study:!!window.study,text:document.body.innerText.slice(0,400)})))
  const info = await page.evaluate(()=>{
    const s = window.study.game.expansion.subway
    return {net:s.net,stations:s.stations,entrances:s.entrances}
  })
  console.log('network',JSON.stringify(info,null,1))
  const assetInfo = await page.evaluate(async ()=>{
    const s = window.study.game.expansion.subway
    s.loadAssets()
    await s.assetsReady
    return {state:s.assetState,stats:s.assetStats,merge:s.mergeStats,
      placements:Object.fromEntries(Object.entries(s.placements)
        .map(([k,v])=>[k,v.length]))}
  })
  console.log('assets',JSON.stringify(assetInfo,null,1))
  const shot = async (name,frame) => {
    const out = await page.evaluate(f=>{
      const record = window.study.draw(f)
      return {record,png:document.querySelector('#scene').toDataURL().split(',')[1]}
    },frame)
    writeFileSync(join(dest,name+'.png'),Buffer.from(out.png,'base64'))
    console.log(name,out.record.mode,out.record.position.map(x=>x.toFixed(1)).join(' '),
      'cam',out.record.camera.map(x=>x.toFixed(1)).join(' '),'calls',out.record.calls)
    return out.record
  }
  const {net,stations} = info
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  const at = (u,v,y) => [net.x+c*u+s*v,y,net.z-s*u+c*v]
  // Camera forward is (-sin yaw,-cos yaw); face along local +u or -v.
  const faceU = Math.atan2(-c,s), faceMinusV = Math.atan2(s,c)
  const view = yaw => ({yaw,pitch:.05,zoom:4.5})
  const mid = stations[1]
  // Entrance from the street.
  await shot('entrance',{reset:true,warp:at(-16,50,-19.05),heading:0,
    view:view(faceMinusV),steps:25})
  // Walk in: start at the stair head, hold forward down both flights.
  await shot('walk-in-start',{reset:true,warp:at(0,42,-19.05),heading:0,
    view:view(faceMinusV),steps:5})
  await page.evaluate(()=>window.study.draw({steps:60*6,input:{y:1},blind:true}))
  const walked = await shot('walk-in-mezzanine',{steps:25})
  console.log('walked to y',walked.position[1].toFixed(2))
  // Mezzanine, platform, tunnel, train at the platform.
  await shot('mezzanine',{reset:true,warp:at(-14,15,-27.3),heading:0,
    view:view(faceU),steps:25})
  await shot('platform',{reset:true,warp:at(-34,7.6,-30.4),heading:0,
    view:view(faceU),steps:25})
  await shot('tunnel',{reset:true,warp:at(80,5.9,-30.7),heading:0,
    view:view(faceU),steps:25})
  // Detailed train at the platform: advance game time until a train
  // is dwelling/approaching Summit Central, then shoot from its side.
  const trainSide = await page.evaluate(()=>{
    const s = window.study.game.expansion.subway
    for (let i=0;i<400;i++) {
      const t = s.trains.find(t=>t.state.doors&&t.state.u===0)
      if (t) return t.dir
      window.study.draw({steps:60,blind:true})
    }
    return 1
  })
  console.log('train side',trainSide)
  await shot('train',{reset:true,warp:at(-16,trainSide>0?-7.6:7.6,-30.4),
    heading:0,view:view(faceU),steps:25})
  await shot('platform-wall',{reset:true,warp:at(6,-1,-30.4),heading:0,
    view:{yaw:faceMinusV+Math.PI,pitch:.02,zoom:5},steps:25})
  await shot('mezzanine-props',{reset:true,warp:at(-9,22.5,-27.3),heading:0,
    view:view(faceU),steps:25})
  await shot('tunnel-lining',{reset:true,warp:at(96,5.9,-30.7),heading:0,
    view:view(faceU),steps:25})
  // Walk back out up the entrance stair.
  await shot('walk-out-start',{reset:true,warp:at(0,25,-27.3),heading:0,
    view:{yaw:faceMinusV+Math.PI,pitch:.05,zoom:4.5},steps:5})
  await page.evaluate(()=>window.study.draw({steps:60*9,input:{y:1},blind:true}))
  const out = await shot('walk-out-street',{steps:25})
  console.log('walked out to y',out.position[1].toFixed(2))
  if (errors.length) throw Error('console errors: '+errors.join('\n'))
  console.log('no console errors; shots in out/shots-subway')
} finally { await browser.close() }

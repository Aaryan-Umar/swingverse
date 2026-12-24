// Underground verification: serve the capture build, read where the
// subway placed itself, walk in through an entrance, and screenshot
// the entrance, mezzanine, platform and tunnel. Run after
// `npx vite build --mode capture`.
import {chromium} from 'playwright-core'
import {existsSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join,extname} from 'node:path'
import {homedir} from 'node:os'

const root = resolve(process.env.SUBWAY_BUILD||'out/capture')
const dest = resolve(process.env.SUBWAY_SHOTS||'out/shots-subway')
mkdirSync(dest,{recursive:true})
const cache = join(homedir(),'.cache/ms-playwright')
const executablePath = process.env.CHROME || (existsSync(cache) &&
  readdirSync(cache).filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
    .flatMap(n=>[join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell'),
      join(cache,n,'chrome-linux/headless_shell')])
    .find(existsSync)) || undefined
const browser = await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
try {
  const fast = !!process.env.SUBWAY_FAST
  const page = await browser.newPage({viewport:{width:fast?720:960,height:fast?405:540},serviceWorkers:'block'})
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if (m.type()==='error'||m.type()==='warning') {
    if (/GL Driver Message.*Performance|Failed to load resource|texSubImage2D: no pixels|KHR_parallel_shader_compile/.test(m.text())) { console.log('ignored warning',m.text().slice(0,120)); return }
    errors.push(m.text()); console.log('console',m.type(),m.text().slice(0,500))} })
  page.on('requestfailed',r=>console.log('requestfailed',r.url(),r.failure()?.errorText))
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
    {},{timeout:Number(process.env.SUBWAY_WAIT||600000)})
  console.log('page state',await page.evaluate(()=>({study:!!window.study,text:document.body.innerText.slice(0,400)})))
  const info = await page.evaluate(()=>{
    const s = window.study.game.expansion.subway
    return {net:s.net,stations:s.stations,entrances:s.entrances,placement:s.placement}
  })
  console.log('network',JSON.stringify(info,null,1))
  // Dense placement audit: every entrance's whole built extent
  // sampled at 0.25 m against the real colliders, plus the width
  // and centre of the pavement strip it sits in. road/blocked must
  // be 0 for all five — anything else is a stairwell in the
  // carriageway or inside a building.
  const audit = await page.evaluate(()=>{
    const s = window.study.game.expansion.subway
    const t = performance.now()
    const rows = s.auditEntrances(.25)
    return {ms:Math.round(performance.now()-t),rows}
  })
  console.log('entrance audit',JSON.stringify(audit,null,1))
  if (audit.rows.some(r=>!r.valid))
    console.log('AUDIT FAIL: entrance on carriageway/blocked:',
      audit.rows.filter(r=>!r.valid).map(r=>r.name).join(', '))
  else console.log('AUDIT PASS: all 5 entrances flush on pavement')
  const assetInfo = await page.evaluate(async ()=>{
    const s = window.study.game.expansion.subway
    s.loadAssets()
    await s.assetsReady
    return {state:s.assetState,stats:s.assetStats,merge:s.mergeStats,
      placements:Object.fromEntries(Object.entries(s.placements)
        .map(([k,v])=>[k,v.length]))}
  })
  console.log('assets',JSON.stringify(assetInfo,null,1))
  const only = (process.env.SUBWAY_ONLY||'').split(',').filter(Boolean)
  const shot = async (name,frame) => {
    if (only.length && !only.includes(name))
      return {position:[0,0,0],camera:[0,0,0],mode:'skip',calls:0,triangles:0}
    const out = await page.evaluate(f=>{
      const record = window.study.draw(f)
      return {record,png:document.querySelector('#scene').toDataURL().split(',')[1]}
    },frame)
    writeFileSync(join(dest,name+'.png'),Buffer.from(out.png,'base64'))
    console.log(name,out.record.mode,out.record.position.map(x=>x.toFixed(1)).join(' '),
      'cam',out.record.camera.map(x=>x.toFixed(1)).join(' '),'calls',out.record.calls,'tris',out.record.triangles)
    return out.record
  }
  const {net,stations} = info
  const c = Math.cos(net.yaw), s = Math.sin(net.yaw)
  const at = (u,v,y) => [net.x+c*u+s*v,y,net.z-s*u+c*v]
  // Camera forward is (-sin yaw,-cos yaw); face along local +u or -v.
  const faceU = Math.atan2(-c,s), faceMinusV = Math.atan2(s,c)
  const view = yaw => ({yaw,pitch:.05,zoom:4.5})
  const mid = stations[1]
  // Every entrance from the street, head-on along the pavement:
  // frame, rails and pole must sit inside the pavement strip with
  // carriageway clear on the kerb side.
  for (const [i,e] of info.entrances.entries())
    await shot(`entrance-${i}-${e.kind}`,{reset:true,
      warp:at(e.u,e.v+13,-19.05),heading:0,
      view:view(faceMinusV),steps:25})
  // Entrance from the street.
  await shot('entrance',{reset:true,warp:at(-16,50,-19.05),heading:0,
    view:view(faceMinusV),steps:25})
  // Walk in: start at the stair head, hold forward down both flights.
  await shot('walk-in-start',{reset:true,warp:at(0,42,-19.05),heading:0,
    view:view(faceMinusV),steps:5})
  if (!fast) await page.evaluate(()=>window.study.draw({steps:60*6,input:{y:1},blind:true}))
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
  await shot('turnstiles',{reset:true,warp:at(-7,23.2,-27.3),heading:0,
    view:{yaw:faceU,pitch:.12,zoom:5},steps:25})
  await shot('track-level',{reset:true,warp:at(-20,0,-31.55),heading:0,
    view:view(faceU),steps:25})
  await shot('end-cap',{reset:true,warp:at(288,5.9,-30.7),heading:0,
    view:view(faceU),steps:25})
  await shot('emergency',{reset:true,warp:at(115,9,-30.75),heading:0,
    view:{yaw:faceMinusV+Math.PI,pitch:.05,zoom:4.5},steps:25})
  await shot('bench-wall',{reset:true,warp:at(-18,6.2,-30.4),heading:0,
    view:{yaw:faceMinusV+Math.PI,pitch:.02,zoom:4},steps:25})
  // Walk back out up the entrance stair.
  await shot('walk-out-start',{reset:true,warp:at(0,25,-27.3),heading:0,
    view:{yaw:faceMinusV+Math.PI,pitch:.05,zoom:4.5},steps:5})
  if (!fast) await page.evaluate(()=>window.study.draw({steps:60*9,input:{y:1},blind:true}))
  const out = await shot('walk-out-street',{steps:25})
  console.log('walked out to y',out.position[1].toFixed(2))
  if (errors.length) throw Error('console errors: '+errors.join('\n'))
  console.log('no console errors; shots in',dest)
} finally { await browser.close() }

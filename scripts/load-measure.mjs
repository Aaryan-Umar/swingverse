// Measure loading smoothness of a built client: progress paint
// timestamps, dwell at each percent (the 87% freeze), long tasks.
// Usage: node scripts/load-measure.mjs [buildDir] [label]
// Headless software WebGL exaggerates GPU waits; use for CPU/long-task
// regression, Nathan's GPU for the verdict.
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFileSync,existsSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,extname,resolve} from 'node:path'
import {homedir} from 'node:os'

const buildDir = resolve(process.argv[2] || 'out/capture')
const label = process.argv[3] || 'load'
const MIME = {'.html':'text/html','.js':'text/javascript','.css':'text/css',
  '.json':'application/json','.webp':'image/webp','.png':'image/png',
  '.svg':'image/svg+xml','.woff2':'font/woff2','.mp3':'audio/mpeg',
  '.bin':'application/octet-stream','':'application/octet-stream'}
const server = createServer((req,res)=>{
  let path = decodeURIComponent(new URL(req.url,'http://x').pathname)
  if (path === '/') path = '/index.html'
  const file = join(buildDir,path)
  if (!existsSync(file)) { res.writeHead(404); res.end(); return }
  res.writeHead(200,{'content-type':MIME[extname(file)] ?? 'application/octet-stream'})
  res.end(readFileSync(file))
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const port = server.address().port
const cache = join(homedir(),'.cache/ms-playwright')
const executablePath = process.env.CHROME ||
  join(cache,'chromium-1194/chrome-linux/chrome')
const browser = await chromium.launch({executablePath,args:[
  '--use-angle=swiftshader','--disable-dev-shm-usage',
  '--enable-unsafe-swiftshader','--enable-webgl']})
const page = await browser.newPage({viewport:{width:480,height:270}})
const errors = []
page.on('pageerror',e=>errors.push(String(e)))
page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()) })
page.on('response',r=>{ if (r.status()>=400) errors.push(r.status()+' '+r.url()) })
await page.addInitScript(()=>{
  window.__loadProbe = {samples:[],longTasks:[],t0:performance.now()}
  try {
    new PerformanceObserver(list=>{
      for (const e of list.getEntries())
        window.__loadProbe.longTasks.push(
          {at:Math.round(e.startTime),ms:Math.round(e.duration)})
    }).observe({entryTypes:['longtask']})
  } catch {}
  const tick = ()=>{
    const pct = document.getElementById('dawn-percent')?.textContent
    const stage = document.getElementById('dawn-stage')?.textContent
    const ready = document.getElementById('dawn')?.classList.contains('ready') ||
      !document.getElementById('dawn')
    const last = window.__loadProbe.samples.at(-1)
    if (!last || last.pct !== pct || last.stage !== stage)
      window.__loadProbe.samples.push(
        {at:Math.round(performance.now()-window.__loadProbe.t0),pct,stage})
    if (!ready && performance.now()-window.__loadProbe.t0 < 240000)
      requestAnimationFrame(tick)
    else window.__loadProbe.doneAt =
      Math.round(performance.now()-window.__loadProbe.t0)
  }
  requestAnimationFrame(tick)
})
const started = Date.now()
await page.goto(`http://127.0.0.1:${port}/?quality=low`,{waitUntil:'commit',timeout:60000})
for(let i=0;i<22;i++){
  const done=await page.evaluate(()=>window.__loadProbe?.doneAt).catch(()=>null)
  const last=await page.evaluate(()=>window.__loadProbe?.samples?.at(-1)).catch(()=>null)
  console.log('poll',i*10+'s',JSON.stringify(last),'done',done)
  if(done)break
  await page.waitForTimeout(10000)
}
const probe = await page.evaluate(()=>window.__loadProbe)
await browser.close(); server.close()
const samples = probe.samples ?? []
const dwell = samples.map((s,i)=>({
  pct:s.pct,stage:s.stage,at:s.at,
  dwell:(samples[i+1]?.at ?? probe.doneAt ?? s.at)-s.at}))
  .sort((a,b)=>b.dwell-a.dwell)
const longTasks = (probe.longTasks ?? []).sort((a,b)=>b.ms-a.ms)
const report = {label,buildDir,wallMs:Date.now()-started,
  doneAt:probe.doneAt ?? null,errors:errors.slice(0,10),
  sampleCount:samples.length,
  worstDwell:dwell.slice(0,8),
  longTaskCount:longTasks.length,
  longTasksOver200:longTasks.filter(t=>t.ms>200).length,
  worstLongTasks:longTasks.slice(0,10),
  samples}
mkdirSync('out/bench',{recursive:true})
writeFileSync(`out/bench/${label}.json`,JSON.stringify(report,null,2))
console.log(JSON.stringify({...report,samples:undefined},null,2))

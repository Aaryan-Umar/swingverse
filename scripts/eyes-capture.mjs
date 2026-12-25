import {chromium} from 'playwright-core'
import {join} from 'node:path'; import {homedir} from 'node:os'; import {mkdirSync} from 'node:fs'
import {serve} from './serve.mjs'
const label=process.argv[2]||'before', outfit=process.argv[3]||'', person=process.argv[4]||''
const w=+(process.argv[5]||1280),h=+(process.argv[6]||720)
mkdirSync(`out/eyes/${label}`,{recursive:true})
const server=await serve('build',0)
const port=server.address().port
const browser=await chromium.launch({executablePath:join(homedir(),'.cache/ms-playwright/chromium-1194/chrome-linux/chrome'),args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
const page=await browser.newPage({viewport:{width:w,height:h}})
page.on('pageerror',e=>console.log('PAGEERROR',String(e)))
page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())})
await page.addInitScript(([outfit,person])=>{
  if(outfit||person)localStorage.setItem('swing-character',JSON.stringify({won:[],...(outfit?{outfit}:{}) ,...(person?{person}:{})}))
  window.__eyes={t0:performance.now(),out:null,done:null}
  new MutationObserver(()=>{
    const d=document.getElementById('dawn'); if(!d)return
    if(d.classList.contains('eyes-out')&&!window.__eyes.out)window.__eyes.out=performance.now()-window.__eyes.t0
    if(d.classList.contains('done')&&!window.__eyes.done)window.__eyes.done=performance.now()-window.__eyes.t0
  }).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class']})
},[outfit,person])
await page.goto(`http://127.0.0.1:${port}/?quality=low`,{waitUntil:'commit',timeout:60000})
let shot=0,lastOut=false
for(let i=0;i<240;i++){
  const s=await page.evaluate(()=>({pct:document.getElementById('dawn-percent')?.textContent,cls:document.getElementById('dawn')?.className,eyes:window.__eyes,
    rect:(()=>{const r=document.getElementById('dawn-eyes')?.getBoundingClientRect();return r&&{x:r.x,y:r.y,w:r.width,h:r.height}})(),
    vars:(()=>{const e=document.getElementById('dawn-eyes');return e&&['--eyes-dx','--eyes-dy','--eyes-sx','--eyes-sy'].map(k=>e.style.getPropertyValue(k))})(),
    opacity:document.getElementById('dawn-eyes')?getComputedStyle(document.getElementById('dawn-eyes')).opacity:null,
    transform:document.getElementById('dawn-eyes')?getComputedStyle(document.getElementById('dawn-eyes')).transform:null})).catch(e=>({err:String(e)}))
  console.log(i,JSON.stringify(s))
  if(s.cls?.includes('eyes-out')||s.cls?.includes('done')){
    await page.screenshot({path:`out/eyes/${label}/${String(shot++).padStart(2,'0')}.png`})
    if(shot>=14)break
  }
  await page.waitForTimeout(s.cls?.includes('eyes-out')?180:2000)
}
await browser.close();server.close()

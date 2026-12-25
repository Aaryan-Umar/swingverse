// Visual check of the Eyes Open static fade: the drawn lenses
// never transform, only their opacity changes. (Alignment of the
// real pair behind them is the camera solve in title-transition.js,
// verified live by scripts/eyes-capture.mjs.)
// Usage: node scripts/eyes-harness.mjs
import {chromium} from 'playwright-core'
import {readFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {lensSpec,lensPaths,drawnBox,eyesOpacity} from '../src/title-transition.js'
import {outfit} from '../src/player/wardrobe.js'

const css=readFileSync('src/screen.css','utf8').replace(/@import[^;]+;/,'')
const html=readFileSync('index.html','utf8')
const dawn=html.match(/<div id="dawn">[\s\S]*?<\/div>\n<!--/)[0].replace(/\n<!--$/,'')
const face='data:image/png;base64,'+readFileSync('out/eyes/actual-default/face.png').toString('base64')
mkdirSync('out/eyes/harness',{recursive:true})
const browser=await chromium.launch({executablePath:
  join(homedir(),'.cache/ms-playwright/chromium-1194/chrome-linux/chrome'),
  args:['--disable-dev-shm-usage']})
const spec=lensSpec('spidermiles',outfit('miles'))
const paths=lensPaths(spec)
// Measured real lens box, scaled per viewport from 1280x720.
for(const [w,h] of [[1280,720],[390,844]]){
  const page=await browser.newPage({viewport:{width:w,height:h}})
  await page.setContent(`<style>${css}
    body{background:#191024}
    #face{position:fixed;inset:0;width:100%;height:100%;object-fit:cover}
    </style><img id="face" src="${face}">${dawn}`)
  await page.evaluate(paths=>{
    const el=document.getElementById('dawn-eyes')
    el.querySelectorAll('.lens').forEach((g,i)=>{
      g.querySelector('.rim').setAttribute('d',paths[i].rim)
      g.querySelector('.white').setAttribute('d',paths[i].white)})
  },paths)
  const rect=await page.evaluate(()=>{
    const r=document.getElementById('dawn-eyes').getBoundingClientRect()
    return {left:r.left,top:r.top,width:r.width,height:r.height}})
  const start=drawnBox(spec,rect)
  console.log(w+'x'+h,'rect',JSON.stringify(rect),'drawn',JSON.stringify(start))
  for(const [name,t] of [['0-loading',0],['1-fading',.2],['2-faded',.3]]){
    await page.evaluate(opacity=>{
      const el=document.getElementById('dawn-eyes')
      el.style.opacity=opacity
      document.getElementById('dawn').classList.toggle('eyes-out',opacity<1)
    },eyesOpacity(t))
    await page.waitForTimeout(120)
    await page.screenshot({path:`out/eyes/harness/${w}-${name}.png`})
  }
  await page.close()
}
await browser.close()
console.log('done')

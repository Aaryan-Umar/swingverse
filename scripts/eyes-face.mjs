// Capture the real face at the Eyes Open intro camera (capture build,
// ?proof) for each person/outfit, and measure the white lens pixels.
// Usage: node scripts/eyes-face.mjs [label] [outfit] [person] [w] [h] [steps]
import {chromium} from 'playwright-core'
import {readFileSync,existsSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join,extname} from 'node:path'
import {homedir} from 'node:os'
const [label='face',outfit='',person='',ws='1280',hs='720',steps='1']=process.argv.slice(2)
const width=+ws,height=+hs,root=resolve('out/capture'),dest=resolve('out/eyes',label)
mkdirSync(dest,{recursive:true})
const cache=join(homedir(),'.cache/ms-playwright')
const executablePath=process.env.CHROME||join(cache,'chromium-1194/chrome-linux/chrome')
const browser=await chromium.launch({executablePath,args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,serviceWorkers:'block'})
  page.on('pageerror',e=>console.error('PAGEERROR',e.message))
  page.on('console',m=>{if(m.type()==='error')console.error('CONSOLE',m.text())})
  await page.addInitScript(([outfit,person])=>{
    if(outfit||person)localStorage.setItem('swing-character',JSON.stringify({won:[],...(outfit?{outfit}:{}) ,...(person?{person}:{})}))
  },[outfit,person])
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    const path=resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname)
    if(url.origin!=='http://localhost'||!path.startsWith(root+'/')||!existsSync(path))return route.abort()
    const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'}
    return route.fulfill({path,contentType:type[extname(path)]||'application/octet-stream'})
  })
  await page.goto('http://localhost/?proof&low')
  await page.waitForFunction(()=>window.study||document.querySelector('#dawn.error'),{},{timeout:240000})
  const out=await page.evaluate(async ([steps,outfits])=>{
    const results=[]
    for(const outfit of outfits){
    const {ctx,game}=window.study
    const rec=window.study.draw({steps,outfit:outfit||undefined})
    // Wait for a baked suit shell/textures if one is loading.
    await new Promise(r=>setTimeout(r,2500))
    window.study.draw({steps:1})
    const anchor=game.motor.position,yaw=game.motor.yaw
    const fwd={x:Math.sin(yaw),z:Math.cos(yaw)}
    const cam=ctx.camera
    const baseFov=cam.fov
    cam.fov=baseFov+5;cam.updateProjectionMatrix()
    cam.position.set(anchor.x+fwd.x*.62,anchor.y+1.6,anchor.z+fwd.z*.62)
    cam.up.set(0,1,0)
    cam.lookAt(anchor.x,anchor.y+1.58,anchor.z)
    game.render(0,true)
    const canvas=document.querySelector('#scene')
    const head=globalThis.rook?.bones?.find(b=>b.name==='head')
    const hp=head?head.getWorldPosition(head.position.clone()):null
    results.push({rec,baseFov,yaw,anchor:anchor.toArray(),eye:game.actor.eyes.toArray(),
      root:game.actor.root.position.toArray(),rootYaw:game.actor.root.rotation.y,
      head:hp?hp.toArray():null,look:globalThis.rook?.uniforms?.look?.value?.toArray?.(),
      outfit:game.actor.outfit?.id,playing:game.playing,
      png:canvas.toDataURL().split(',')[1]})
    }
    return results
  },[+steps,outfit?outfit.split(','):['']])
  for(const [i,r] of out.entries()){
    const name=out.length>1?`face-${r.outfit}.png`:'face.png'
    writeFileSync(join(dest,name),Buffer.from(r.png,'base64'));delete r.png
  }
  writeFileSync(join(dest,'face.json'),JSON.stringify(out,null,2))
  console.log(label,JSON.stringify(out))
}finally{await browser.close()}

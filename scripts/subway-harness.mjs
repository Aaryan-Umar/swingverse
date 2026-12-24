// Standalone underground render harness: bundles only subway.js
// (+ three) with a mock ctx/motor, so lighting/material iterations
// render in seconds instead of loading the whole city in
// SwiftShader. The full-game capture (subway-capture.mjs) remains
// the integration check; this is the visual iteration loop.
//
//   node scripts/subway-harness.mjs [outDir]
import {chromium} from 'playwright-core'
import {existsSync,readdirSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {resolve,join,extname} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'

const dest = resolve(process.argv[2]||'out/shots-subway2')
const work = resolve('out/subway-harness')
const srcDir = resolve('out/subway-harness-src')
mkdirSync(dest,{recursive:true}); mkdirSync(work,{recursive:true}); mkdirSync(srcDir,{recursive:true})

writeFileSync(join(srcDir,'entry.js'),`
import * as T from 'three'
import {createSubway,localToWorld,PLATFORM_Y,TRACK_Y,MEZZ_Y,CEILING_Y}
  from '../../src/expansion/subway.js'
const renderer = new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(800,450)
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
document.body.append(renderer.domElement)
const scene = new T.Scene()
scene.background = new T.Color(0x87a6c4)
scene.fog = new T.FogExp2(0x8fa3b8,.0015)
// Surface rig like expansion/index.js: no shadows, leaks underground
// unless the subway depth fade handles it.
const hemi = new T.HemisphereLight(0xbfd4ff,0x4a3b32,.9)
const sun = new T.DirectionalLight(0xffe3c0,2.2)
sun.position.set(300,500,200)
scene.add(hemi,sun)
const camera = new T.PerspectiveCamera(62,800/450,.08,900)
const ctx = {scene,renderer,camera,summit:{position:[0,0,0]},low:false}
const motor = {geo:{query:()=>[],overlap:()=>false}}
const subway = await createSubway(ctx,{motor,settings:{},hurt:()=>{},kill:()=>{},respawn:()=>{}})
const net = subway.net
const W = (u,v,y) => { const p = localToWorld(net,u,v); return [p.x,y,p.z] }
let player = {x:0,y:PLATFORM_Y,z:0}
function stepTo(u,v,y,seconds=1.6) {
  const [x,,z] = W(u,v,y); player = {x,y,z}
  for (let t=0;t<seconds;t+=1/60) subway.step(1/60,player,null)
}
function advance(seconds) {
  for (let t=0;t<seconds;t+=.25) subway.step(Math.min(.25,seconds-t),player,null)
}
// Street context for the entrance shots: the street runs along
// the stair axis (v), pavement strip the stairwell is cut into,
// carriageway to one side, building line to the other.
{
  const ground = (w,d,x,z,color,y=-19.06) => {
    const m = new T.Mesh(new T.BoxGeometry(w,.12,d),
      new T.MeshStandardMaterial({color,roughness:.94}))
    m.position.set(x,y,z); scene.add(m); return m
  }
  // Real Sunset widths: 4 m pavement, kerb, carriageway one side,
  // building line the other. The 3.44 m entrance frame must sit
  // flush between kerb and facade, nothing in the road.
  ground(4,80,0,40,0x9aa0a4)             // sidewalk
  ground(11,80,7.7,40,0x33363a,-19.2)    // carriageway
  ground(.4,80,2.2,40,0x8b9096)          // kerb band
  for (let i=-4;i<=4;i++)                // lane dashes
    ground(.28,3,7.7,40+i*9,0xd8d8d2,-19.13)
  for (let i=0;i<8;i++)                  // pavement joints
    ground(4,.06,0,12+i*8,0x7d838a,-19.0)
  const facade = new T.Mesh(new T.BoxGeometry(2,26,80),
    new T.MeshStandardMaterial({color:0x7a6652,roughness:.95}))
  facade.position.set(-3.1,-6,40); scene.add(facade)
  for (let i=0;i<12;i++) for (let j=0;j<4;j++) {
    const win = new T.Mesh(new T.BoxGeometry(.15,3,2.4),
      new T.MeshStandardMaterial({color:(i+j)%3?0x2c3844:0xd8c9a0,
        roughness:.4}))
    win.position.set(-2.05,-14.5+j*5.5,8+i*6); scene.add(win)
  }
}
window.harness = {subway,net,renderer,scene,
  async ready() { subway.loadAssets(); subway.loadTrainInterior()
    subway.loadMetroSlices()
    await Promise.all([subway.assetsReady,subway.interiorReady,
      subway.metroReady])
    return {state:subway.assetState,stats:subway.assetStats,
      merge:subway.mergeStats,net,
      interiorState:subway.interiorState,
      interiorStats:subway.interiorStats,
      metroState:subway.metroState,metroStats:subway.metroStats,
      metro:Object.fromEntries(Object.entries(subway.metroPlacements)
        .map(([k,v]) => [k,v.length])),
      slices:Object.fromEntries(Object.entries(subway.slicePlacements)
        .map(([k,v]) => [k,v.length]))} },
  boardAtSummit() {
    // Wait for a dwelling train at Summit, stand beside a middle
    // car, board with Jump, and report where the detailed interior
    // landed. The rider stays pinned, so the interior shots that
    // follow use the returned car centre as playerAt.
    for (let i=0;i<600;i++) {
      const t = subway.trains.find(t => t.state.doors && t.state.u===0)
      if (t) {
        const v = Math.sign(t.state.trackV)*6.4
        stepTo(-8,v,PLATFORM_Y,.1)
        if (subway.boardable) {
          subway.step(1/60,player,null,{jumpDown:true})
          stepTo(-8,t.state.trackV,PLATFORM_Y,.1)
          return {dir:t.state.dir,trackV:t.state.trackV,
            ride:subway.ride,placement:subway.interiorPlacement,
            visible:subway.interiorVisible}
        }
      }
      advance(.25)
    }
    return null
  },
  trainAtSummit() {
    stepTo(-16,7.6,PLATFORM_Y,.2)
    for (let i=0;i<400;i++) {
      const t = subway.trains.find(t=>t.state.doors&&t.state.u===0)
      if (t) return t.dir
      advance(.5)
    }
    return 1
  },
  shot({cam,look,playerAt,advanceBy=0,seconds=1.6}) {
    if (advanceBy) advance(advanceBy)
    stepTo(playerAt[0],playerAt[1],playerAt[2],seconds)
    camera.position.fromArray(W(cam[0],cam[1],cam[2]))
    camera.lookAt(...W(look[0],look[1],look[2]))
    renderer.render(scene,camera)
    return {png:renderer.domElement.toDataURL().split(',')[1],
      calls:renderer.info.render.calls,
      tris:renderer.info.render.triangles,
      sun:sun.intensity,hemi:hemi.intensity,
      fog:scene.fog.density,exposure:renderer.toneMappingExposure}
  },
  PLATFORM_Y,TRACK_Y,MEZZ_Y,CEILING_Y}
window.harnessReady = true
`)
writeFileSync(join(work,'index.html'),
  '<!doctype html><meta charset=utf8><body style="margin:0;background:#000">'+
  '<script type="module" src="./entry.js"></script>')
execFileSync(resolve('node_modules/.bin/esbuild'),
  [join(srcDir,'entry.js'),'--bundle','--format=esm','--splitting',
   '--outdir='+work,'--log-level=warning'],{stdio:'inherit'})

const cache = join(homedir(),'.cache/ms-playwright')
const executablePath = process.env.CHROME || (existsSync(cache) &&
  readdirSync(cache).filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
    .flatMap(n=>[join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell'),
      join(cache,n,'chrome-linux/headless_shell')])
    .find(existsSync)) || undefined
const browser = await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader','--enable-webgl']})
try {
  const page = await browser.newPage({viewport:{width:800,height:450}})
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()) })
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    const path = resolve(work,url.pathname==='/'?'index.html':'.'+url.pathname)
    if (!path.startsWith(work+'/')||!existsSync(path)) return route.abort()
    return route.fulfill({path,contentType:
      extname(path)==='.html'?'text/html':'application/javascript'})
  })
  await page.goto('http://localhost/')
  await page.waitForFunction(()=>window.harnessReady,{timeout:120000})
  const info = await page.evaluate(()=>window.harness.ready())
  console.log('assets',JSON.stringify(info))
  const P = -30.4, TR = -31.55, MZ = -27.3
  const only = (process.env.SUBWAY_ONLY||'').split(',').filter(Boolean)
  const shot = async (name,frame) => {
    if (only.length && !only.includes(name)) return
    const out = await page.evaluate(f=>window.harness.shot(f),frame)
    writeFileSync(join(dest,name+'.png'),Buffer.from(out.png,'base64'))
    console.log(name,'calls',out.calls,'tris',out.tris,
      'sun',out.sun.toFixed(2),'fog',out.fog.toFixed(4))
  }
  await shot('h-platform',{cam:[-36,7.4,P+1.65],look:[20,4,P+1.2],playerAt:[-34,7.6,P]})
  await shot('h-bench-wall',{cam:[-19,5.6,P+1.65],look:[-13,10.4,P+1.5],playerAt:[-18,6.2,P]})
  await shot('h-mezzanine',{cam:[-17,14.5,MZ+1.65],look:[18,19,MZ+1.1],playerAt:[-15,15,MZ]})
  await shot('h-newsstand',{cam:[-10.5,20.5,MZ+1.65],look:[-19,15,MZ+1.1],playerAt:[-11,20,MZ]})
  await shot('h-turnstiles',{cam:[-8.5,23.4,MZ+1.8],look:[6,18.6,MZ+.8],playerAt:[-7,23.2,MZ]})
  await shot('h-tunnel',{cam:[78,5.9,-29.05],look:[150,2,-29.6],playerAt:[80,5.9,-30.7]})
  await shot('h-track-level',{cam:[-24,.6,TR+1.5],look:[40,-1,TR+1.1],playerAt:[-20,0,TR]})
  await shot('h-end-cap',{cam:[286,5.9,-29.05],look:[316,0,-29.8],playerAt:[288,5.9,-30.7]})
  await shot('h-emergency',{cam:[115,9.5,-29.1],look:[115,24,-26.4],playerAt:[115,9,-30.75]})
  await shot('h-entrance-stair',{cam:[0,25.5,MZ+1.65],look:[0,40,-20.5],playerAt:[0,25,MZ]})
  const dir = await page.evaluate(()=>window.harness.trainAtSummit())
  console.log('train dir at summit',dir)
  const side = dir>0?-7.6:7.6
  await shot('h-train',{cam:[-20,side,P+1.65],look:[24,-side*.45,P+1.3],
    playerAt:[-16,side,P]})
  await shot('h-train-front',{cam:[26,side,P+1.65],
    look:[0,dir>0?-3.2:3.2,P+1.4],playerAt:[24,side,P]})
  await shot('h-platform-slices',{cam:[-45,6.9,P+1.65],
    look:[-38.5,9.5,P+.55],playerAt:[-42,7.6,P]})
  const boarded = await page.evaluate(()=>window.harness.boardAtSummit())
  console.log('boarded',JSON.stringify(boarded))
  if (boarded?.placement) {
    const {u:carU,v:trackV,dir} = boarded.placement
    await shot('h-train-interior',{cam:[carU-dir*6.3,trackV,P+1.62],
      look:[carU+dir*7.5,trackV,P+1.2],playerAt:[carU,trackV,P],
      seconds:.3})
    await shot('h-train-interior-door',
      {cam:[carU+dir*2.6,trackV,P+1.6],
       look:[carU-dir*.5,trackV+Math.sign(trackV)*1.5,P+1.25],
       playerAt:[carU,trackV,P],seconds:.3})
    await shot('h-train-interior-bench',
      {cam:[carU-dir*3.4,trackV,P+1.55],
       look:[carU+dir*2,trackV-Math.sign(trackV)*1.3,P+.55],
       playerAt:[carU,trackV,P],seconds:.3})
  }
  await shot('h-surface',{cam:[7,53,-16.6],look:[0,38,-19],
    playerAt:[1,50,-19.05]})
  await shot('h-surface-close',{cam:[4.5,46.5,-17.2],look:[0,37,-19.2],
    playerAt:[1,45,-19.05]})
  await shot('h-surface-head',{cam:[3.2,45.5,-17.5],look:[-.5,36,-19.6],
    playerAt:[3,45,-19.05]})
  await shot('h-street-context',{cam:[13,28,-15.8],look:[-1,39,-19.2],
    playerAt:[12,30,-19.05]})
  await shot('h-street-along',{cam:[2.6,52,-17.2],look:[-.5,36,-19.3],
    playerAt:[2.6,51,-19.05]})
  if (errors.length) throw Error('console errors: '+errors.join('\n'))
  console.log('no console errors; harness shots in',dest)
} finally { await browser.close() }

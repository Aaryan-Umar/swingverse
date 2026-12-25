import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {EYES_INTRO,INTRO_WARM_POSES,createSettleGate,introPose,lensSpec,lensPaths,drawnBox,projectLensBox,eyesMorph,eyesOpacity} from '../src/title-transition.js'
import {outfit} from '../src/player/wardrobe.js'
import {createExpansionSettings} from '../src/expansion/settings.js'
import {SETTINGS} from '../src/game/input/menu.js'

const css = readFileSync(new URL('../src/screen.css',import.meta.url),'utf8')
const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
const html = readFileSync(new URL('../index.html',import.meta.url),'utf8')
const expansion = readFileSync(new URL('../src/expansion/index.js',import.meta.url),'utf8')

test('Eyes Open is the only transition, selector removed', () => {
  assert.equal(EYES_INTRO.id,'eyes')
  assert.ok(!SETTINGS.some(s=>s.do==='cycleTitleTransition'),'no Title FX selector')
  const store = {v:{'swing-expansion':JSON.stringify({titleTransition:'comic',devMode:true})},
    getItem(k){return this.v[k]??null},setItem(k,v){this.v[k]=v}}
  const s = createExpansionSettings(store)
  assert.equal(s.titleTransition,undefined,'old stored variant is dropped')
  assert.equal(s.devMode,true,'other settings survive')
  assert.doesNotMatch(main,/playTitleTransition|cycleTitleTransition|previewTitle/)
  assert.doesNotMatch(css,/data-transition|in-world/)
})

test('loading screen is blinking eyes that crossfade out', () => {
  assert.match(html,/id="dawn-eyes"/)
  assert.equal((html.match(/class="lens"/g)||[]).length,2,'two lenses')
  assert.match(css,/#dawn-eyes \.lens\{[^}]*animation:dawn-blink/)
  assert.match(css,/@keyframes dawn-blink/)
  assert.match(css,/#dawn\.eyes-out::before\{opacity:0/,'background fades separately')
  assert.match(main,/projectLensBox\(/,'morph tracks the projected real lenses')
  assert.match(main,/holdEyesOpen/,'real lenses held open during the morph')
  assert.doesNotMatch(css,/--eyes-dx/,'no guessed CSS alignment vars')
  // One single evenly-spaced blink: exactly one closed keyframe.
  const blink=css.match(/@keyframes dawn-blink\{([\s\S]*?)\n\}/)[1]
  assert.equal((blink.match(/scaleY\(\.05\)/g)||[]).length,1,'single blink')
  assert.doesNotMatch(blink,/scaleY\(\.35\)/,'no half-blink after')
  assert.match(css,/animation:dawn-blink 3\.6s/)
  assert.match(main,/screen\.classList\.add\('ready','eyes-out'\)/)
})

test('morph buffers until frame times settle', () => {
  // Stable 60fps still waits out the minimum buffer.
  let gate=createSettleGate()
  let now=0,ready=false
  for(let i=0;i<80&&!ready;i++){now+=16.7;ready=gate.sample(now,16.7)}
  assert.ok(ready&&now>=900&&now<1100,`stable opens after the buffer (${now}ms)`)
  // A spike inside the window holds the morph until it flushes out.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<200&&!ready;i++){
    const frame=i===50?240:16.7
    now+=frame;ready=gate.sample(now,frame)
  }
  assert.ok(ready&&now>50*16.7+9*16.7,'spike delays past its flush')
  assert.ok(gate.worst<=55,'window is clean when it opens')
  // A tap hurries the minimum but not the stability check.
  gate=createSettleGate();now=0
  for(let i=0;i<5;i++){now+=16.7;assert.equal(gate.sample(now,16.7,{hurry:true}),false)}
  now+=300;assert.equal(gate.sample(now,300,{hurry:true}),false,'hurry still needs stable frames')
  for(let i=0;i<6;i++){now+=16.7;ready=gate.sample(now,16.7,{hurry:true})}
  assert.ok(ready&&now<700,'hurried buffer opens early once stable')
  // A device that never settles is capped, not held forever.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<400&&!ready;i++){const frame=i%5===4?200:16.7;now+=frame;ready=gate.sample(now,frame)}
  assert.ok(ready&&now>=4500&&now<4700,`cap opens it (${now}ms)`)
  // A device slower than a frame a second still leaves buffering:
  // each >1s frame resets stability but credits the cap.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<20&&!ready;i++){now+=2000;ready=gate.sample(now,2000)}
  assert.ok(ready&&now<=10000,`slow frames reach the cap (${now}ms)`)
  // One hidden-tab minute does not spend the cap by itself.
  gate=createSettleGate();now=60000
  assert.equal(gate.sample(now,60000),false,'hidden gap alone does not open')
  // The warm tour covers the whole arc and returns to the eyes.
  assert.equal(INTRO_WARM_POSES[0],0)
  assert.equal(INTRO_WARM_POSES.at(-1),0)
  assert.ok(INTRO_WARM_POSES.includes(1))
  // Wiring: buffering stage, eyes stay opaque until ready, and the
  // morph's drop-shadow repaint is off while it transforms.
  assert.match(main,/stage\('Buffering…'\)/)
  const readyAt=main.indexOf('await introApi.ready()')
  const outAt=main.indexOf("screen.classList.add('ready','eyes-out')")
  assert.ok(readyAt>0&&outAt>readyAt,'eyes-out only after the buffer')
  assert.match(main,/introSample\(Math\.max\(elapsed\*1000/,'gate fed real frame times')
  assert.match(css,/#dawn\.eyes-out #dawn-eyes\{filter:none;will-change:transform,opacity\}/)
})

test('health bar waits for full load and the transition', () => {
  assert.match(expansion,/hud\.style\.cssText = 'display:none;/,'hidden from creation')
  assert.match(expansion,/const on = loaded && settings\.health/,'gated on loaded')
  assert.match(expansion,/function revealHealth\(\)/)
  const playAt = main.indexOf('await playing')
  const revealAt = main.indexOf('game.expansion?.revealHealth()',playAt)
  assert.ok(playAt > 0 && revealAt > playAt,'revealed only after the transition')
})

test('intro starts on the eyes, arcs around, ends on gameplay', () => {
  const anchor={x:10,y:50,z:-20}, yaw=.7
  const fwd={x:Math.sin(yaw),z:Math.cos(yaw)}
  const target={x:anchor.x-fwd.x*7,y:53,z:anchor.z-fwd.z*7}
  const eye={x:anchor.x+.03,y:anchor.y+1.53,z:anchor.z-.02}
  const start=introPose(0,anchor,yaw,target,eye)
  const end=introPose(1,anchor,yaw,target,eye)
  const faceDist=Math.hypot(start.position.x-eye.x,start.position.z-eye.z)
  assert.ok(Math.abs(faceDist-.62)<.01,`starts face to face (${faceDist}m)`)
  assert.deepEqual(start.look,eye,'looking at the live eye position, not a guessed height')
  assert.equal(introPose(.2,anchor,yaw,target,eye).roll,0,'no camera roll while drawn lenses morph')
  assert.deepEqual(end.position,target,'ends exactly on the gameplay camera')
  assert.equal(end.turn,0); assert.equal(end.blend,1)
  let prev=start.position
  for(let i=1;i<=40;i++){
    const p=introPose(i/40,anchor,yaw,target,eye).position
    assert.ok(Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)<1.2,`continuous at ${i/40}`)
    const bodyDist=Math.hypot(p.x-anchor.x,p.z-anchor.z)
    assert.ok(bodyDist>.45||i>36,`never through the body at ${i/40} (${bodyDist}m)`)
    prev=p
  }
})

test('morph lands exactly on the live projected lens box', () => {
  // Measured Spidermiles intro frame (1280x720): real lens pair
  // bbox centre (595,440), 189x163 -- offset from screen centre by
  // the idle pose, which the old anatomical formula missed by
  // ~150px vertically. The morph must land there, at any aspect.
  for(const [w,h] of [[800,450],[1280,720],[390,844],[1920,1080]]){
    const spec=lensSpec('spidermiles',outfit('miles'))
    const rect={left:w*.03,top:h*.1,width:w*.94,height:Math.min(h*.42,302)}
    const start=drawnBox(spec,rect)
    const target={cx:w*.465,cy:h*.611,width:w*.148,height:h*.226,angle:.04}
    const m=eyesMorph(rect,start,target,1).match(/matrix\(([^)]+)\)/)[1].split(',').map(Number)
    const apply=(x,y)=>[rect.left+m[0]*(x-rect.left)+m[2]*(y-rect.top)+m[4],
      rect.top+m[1]*(x-rect.left)+m[3]*(y-rect.top)+m[5]]
    const [cx,cy]=apply(start.left+start.width/2,start.top+start.height/2)
    assert.ok(Math.abs(cx-target.cx)<1e-6&&Math.abs(cy-target.cy)<1e-6,`${w}x${h} centre`)
    const [lx,ly]=apply(start.left,start.top+start.height/2)
    const [rx,ry]=apply(start.left+start.width,start.top+start.height/2)
    assert.ok(Math.abs(Math.hypot(rx-lx,ry-ly)-target.width)<1e-6,`${w}x${h} width`)
    assert.ok(Math.abs(Math.atan2(ry-ly,rx-lx)-target.angle)<1e-9,`${w}x${h} rotation`)
    assert.equal(eyesOpacity(0),1);assert.equal(eyesOpacity(.78),1)
    assert.equal(eyesOpacity(1),0,'fade only after landing')
  }
})

test('lens spec follows person and outfit family', () => {
  assert.equal(lensSpec('spidermiles',outfit('miles')).family,'miles')
  assert.equal(lensSpec('peter',outfit('classicv2')).family,'baked')
  assert.equal(lensSpec('spidermiles',outfit('symbiotev2')).family,'baked')
  assert.equal(lensSpec('spidermiles',outfit('black-symbiote')).family,'black')
  assert.equal(lensSpec('nia',outfit('ghost-spider')).family,'generic')
  assert.equal(lensSpec('kai',outfit('moss')).family,'face')
  // Baked lenses are far shorter than Spidermiles' own; heights scale.
  assert.ok(lensSpec('peter',outfit('classicv2')).halfH<.03)
  assert.ok(lensSpec('spidermiles',outfit('miles')).halfH>.045)
  assert.ok(lensSpec('nia',outfit('ghost-spider')).halfW>
    lensSpec('tam',outfit('ghost-spider')).halfW,'person height scales the pair')
  for(const id of ['miles','classicv2','black-symbiote','ghost-spider']){
    const paths=lensPaths(lensSpec('spidermiles',outfit(id)))
    assert.equal(paths.length,2);assert.match(paths[0].white,/^M/);assert.match(paths[1].rim,/Z$/)
  }
})

test('projected lens box follows the eye position and head tilt', () => {
  const spec=lensSpec('spidermiles',outfit('miles'))
  const project=p=>({x:640+p.x*1000,y:360-p.y*1000})
  const box=projectLensBox({x:-.045,y:-.08,z:0},{x:1,y:0,z:0},{x:0,y:1,z:0},spec,project)
  assert.ok(Math.abs(box.cx-595)<1&&Math.abs(box.cy-440)<1,'measured centre')
  assert.ok(Math.abs(box.width-2*spec.halfW*1000)<1e-9)
  const tilted=projectLensBox({x:0,y:0,z:0},{x:.995,y:.1,z:0},{x:-.1,y:.995,z:0},spec,project)
  assert.ok(Math.abs(tilted.angle+Math.atan2(.1,.995))<1e-9,'head tilt rotates the box')
})

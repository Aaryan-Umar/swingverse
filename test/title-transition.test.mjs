import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {EYES_INTRO,INTRO_WARM_POSES,INTRO_FADE,INTRO_FOV_LIFT,createSettleGate,introPose,lensSpec,lensPaths,drawnBox,projectLensBox,lensCamera,eyesOpacity} from '../src/title-transition.js'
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
  // The fresh-player default pair is drawn in the HTML itself, so
  // the lenses blink from the first paint -- before main.js has
  // downloaded, run, and read the closet (setDawnEyes then swaps
  // in a returning player's worn outline). Exact paths, so a
  // lensSpec change cannot silently leave the first paint stale.
  const drawn=[...html.matchAll(/class="(?:rim|white)"[^>]*\bd="([^"]+)"/g)].map(m=>m[1])
  const miles=lensPaths(lensSpec('spidermiles',outfit('miles')))
  assert.deepEqual(drawn,[miles[0].rim,miles[0].white,miles[1].rim,miles[1].white],
    'default lenses present from first paint')
  assert.match(css,/#dawn-eyes \.lens\{[^}]*animation:dawn-blink/)
  assert.match(css,/@keyframes dawn-blink/)
  assert.match(css,/#dawn\.eyes-out::before\{opacity:0/,'background fades separately')
  assert.match(main,/lensCamera\(/,'camera solved to the static drawn pair')
  assert.match(main,/holdEyesOpen/,'real lenses held open during the fade')
  // The drawn lenses never transform: no morph anywhere, no
  // transform writes, no stretched aspect, no filter to repaint.
  assert.doesNotMatch(main,/eyesMorph|style\.transform/,'no drawn-lens transform')
  assert.doesNotMatch(html,/preserveAspectRatio="none"/,'drawn pair not stretched')
  assert.match(css,/#dawn-eyes\{[^}]*aspect-ratio:150\/124/,'element keeps viewBox aspect')
  assert.doesNotMatch(css,/#dawn-eyes\{[^}]*filter:/,'no drop-shadow repaint on fade')
  assert.match(css,/#dawn\.eyes-held \.lens\{animation:none/,'blink stops while buffering')
  assert.doesNotMatch(css,/--eyes-dx/,'no guessed CSS alignment vars')
  // One single evenly-spaced blink: exactly one closed keyframe.
  const blink=css.match(/@keyframes dawn-blink\{([\s\S]*?)\n\}/)[1]
  assert.equal((blink.match(/scaleY\(\.05\)/g)||[]).length,1,'single blink')
  assert.doesNotMatch(blink,/scaleY\(\.35\)/,'no half-blink after')
  assert.match(css,/animation:dawn-blink 3\.6s/)
  assert.match(main,/screen\.classList\.add\('ready','eyes-out'\)/)
})

test('reveal buffers until frames settle and streaming drains', () => {
  // Stable 60fps still waits out the minimum buffer.
  let gate=createSettleGate()
  let now=0,ready=false
  for(let i=0;i<120&&!ready;i++){now+=16.7;ready=gate.sample(now,16.7)}
  assert.ok(ready&&now>=1100&&now<1300,`stable opens after the buffer (${now}ms)`)
  // A single skipped frame (33ms at 60Hz) inside the window holds
  // the reveal until it flushes out: no hitch is called settled.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<300&&!ready;i++){
    const frame=i===60?50:16.7
    now+=frame;ready=gate.sample(now,frame)
  }
  assert.ok(ready&&now>60*16.7+50+10*16.7,'hitch delays past its flush')
  assert.ok(gate.worst<=gate.median*1.6+6,'window is clean when it opens')
  // Streaming still arriving holds the reveal however stable the
  // frames are, and stability restarts once the queue drains.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<180;i++){now+=16.7;ready=gate.sample(now,16.7,{busy:true})}
  assert.equal(ready,false,'busy streaming holds the reveal')
  for(let i=0;i<30&&!ready;i++){now+=16.7;ready=gate.sample(now,16.7)}
  assert.ok(ready,'opens once streaming drains and frames settle')
  // A tap hurries the minimum and the streaming wait, but not the
  // stability check.
  gate=createSettleGate();now=0
  for(let i=0;i<5;i++){now+=16.7;assert.equal(gate.sample(now,16.7,{hurry:true,busy:true}),false)}
  now+=300;assert.equal(gate.sample(now,300,{hurry:true}),false,'hurry still needs stable frames')
  for(let i=0;i<6;i++){now+=16.7;ready=gate.sample(now,16.7,{hurry:true,busy:true})}
  assert.ok(ready&&now<700,'hurried buffer opens early once stable')
  // A device that never settles is capped, not held forever.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<600&&!ready;i++){const frame=i%5===4?200:16.7;now+=frame;ready=gate.sample(now,frame)}
  assert.ok(ready&&now>=6000&&now<6200,`cap opens it (${now}ms)`)
  // A device slower than a frame a second still leaves buffering:
  // each >1s frame resets stability but credits the cap.
  gate=createSettleGate();now=0;ready=false
  for(let i=0;i<20&&!ready;i++){now+=2000;ready=gate.sample(now,2000)}
  assert.ok(ready&&now<=12000,`slow frames reach the cap (${now}ms)`)
  // One hidden-tab minute does not spend the cap by itself.
  gate=createSettleGate();now=60000
  assert.equal(gate.sample(now,60000),false,'hidden gap alone does not open')
  // The warm tour covers the whole arc twice and returns to the eyes.
  assert.equal(INTRO_WARM_POSES[0],0)
  assert.equal(INTRO_WARM_POSES.at(-1),0)
  assert.ok(INTRO_WARM_POSES.filter(t=>t===1).length>=2,'two warm passes')
  // Wiring: buffering stage, eyes stay opaque until ready, the
  // animation clock starts only at the reveal, the sim freezes
  // for the fade, and the governor/crowd stay out of the intro.
  assert.match(main,/stage\('Buffering…'\)/)
  const readyAt=main.indexOf('await introApi.ready()')
  const outAt=main.indexOf("screen.classList.add('ready','eyes-out')")
  const revealAt=main.indexOf('introApi.reveal()')
  assert.ok(readyAt>0&&outAt>readyAt&&revealAt>outAt,'reveal starts the clock after the buffer')
  assert.match(main,/introSample\(Math\.max\(elapsed\*1000/,'gate fed real frame times')
  assert.match(main,/busy:\(ctx\.island\?\.pending/,'gate told about streaming')
  assert.match(main,/introFrozen/,'sim frozen while drawn lenses fade')
  assert.match(main,/if\(!intro\|\|intro\.settling\)pace\.frame/,'no governor resize mid-intro')
  assert.match(main,/introApi\?\.playing\)return setTimeout\(join,600\)/,'crowd waits out the intro')
  assert.match(main,/Math\.min\(frozen\?elapsed:Math\.max\(elapsed,beat\),2\.5\*beat\)/,'hitch slows, never skips')
})

test('health bar waits for full load and the transition', () => {
  assert.match(expansion,/hud\.style\.cssText = 'display:none;/,'hidden from creation')
  assert.match(expansion,/const on = loaded && settings\.health/,'gated on loaded')
  assert.match(expansion,/function revealHealth\(\)/)
  const playAt = main.indexOf('await playing')
  const revealAt = main.indexOf('game.expansion?.revealHealth()',playAt)
  assert.ok(playAt > 0 && revealAt > playAt,'revealed only after the transition')
})

test('intro holds the aligned pose, arcs around, ends on gameplay', () => {
  const anchor={x:10,y:50,z:-20}, yaw=.7
  const fwd={x:Math.sin(yaw),z:Math.cos(yaw)}
  const target={x:anchor.x-fwd.x*7,y:53,z:anchor.z-fwd.z*7}
  const eye={x:anchor.x+.03,y:anchor.y+1.53,z:anchor.z-.02}
  const spec=lensSpec('spidermiles',outfit('miles'))
  const rect={left:483,top:130,width:314,height:314*124/150}
  const align=lensCamera(spec,rect,{width:1280,height:720},44+INTRO_FOV_LIFT)
  const start=introPose(0,anchor,yaw,target,eye,align)
  const end=introPose(1,anchor,yaw,target,eye,align)
  // The camera does not move at all while the drawn lenses fade.
  for(const t of [0,.1,.2,INTRO_FADE.to])
    assert.deepEqual(introPose(t,anchor,yaw,target,eye,align).position,start.position,
      `camera still at t=${t}`)
  assert.equal(introPose(.2,anchor,yaw,target,eye,align).roll,0,'no roll while drawn lenses fade')
  assert.deepEqual(end.position,target,'ends exactly on the gameplay camera')
  assert.equal(end.turn,0); assert.equal(end.blend,1)
  let prev=start.position
  for(let i=1;i<=40;i++){
    const p=introPose(i/40,anchor,yaw,target,eye,align).position
    assert.ok(Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)<1.2,`continuous at ${i/40}`)
    const bodyDist=Math.hypot(p.x-anchor.x,p.z-anchor.z)
    assert.ok(bodyDist>.3||i>36,`never through the body at ${i/40} (${bodyDist}m)`)
    prev=p
  }
})

test('real lenses project exactly onto the static drawn pair', () => {
  // For every viewport and outfit family, solve the camera from
  // the drawn element's box (screen.css sizing: height
  // min(36vh,300px,77.7vw), aspect 150/124, centred in the column
  // above screen centre), place it with introPose, and project
  // the real pair through an independent pinhole model. Centre
  // and size must match the drawn box to sub-pixel.
  for(const [w,h] of [[800,450],[1280,720],[390,844],[1920,1080],[1024,768]])
  for(const [person,out] of [['spidermiles','miles'],['peter','classicv2'],
      ['spidermiles','black-symbiote'],['nia','ghost-spider'],['kai','moss']]){
    const spec=lensSpec(person,outfit(out))
    const eh=Math.min(.36*h,300,.777*w), ew=eh*150/124
    const rect={left:(w-ew)/2,top:h*.42-eh/2,width:ew,height:eh}
    const drawn=drawnBox(spec,rect)
    const fov=44+INTRO_FOV_LIFT
    const align=lensCamera(spec,rect,{width:w,height:h},fov)
    assert.ok(align.distance>.2&&align.distance<.8,
      `${w}x${h} ${out} sane distance ${align.distance}m`)
    const anchor={x:10,y:50,z:-20}, yaw=.7
    const fwd={x:Math.sin(yaw),z:Math.cos(yaw)}
    const right={x:fwd.z,y:0,z:-fwd.x}
    const eye={x:anchor.x+.03,y:anchor.y+1.53,z:anchor.z-.02}
    const target={x:anchor.x-fwd.x*7,y:53,z:anchor.z-fwd.z*7}
    const pose=introPose(0,anchor,yaw,target,eye,align)
    const cam=pose.position
    // Pinhole: camera looks along -fwd, right is `right`, up is Y.
    const tan=Math.tan(fov*Math.PI/360)
    const project=p=>{
      const rel={x:p.x-cam.x,y:p.y-cam.y,z:p.z-cam.z}
      const depth=-(rel.x*fwd.x+rel.z*fwd.z)
      const x=rel.x*right.x+rel.z*right.z
      return {x:(x/(depth*tan*w/h)+1)/2*w, y:(1-rel.y/(depth*tan))/2*h}}
    const centre={x:eye.x,y:eye.y+spec.centreLift,z:eye.z}
    const box=projectLensBox(centre,right,{x:0,y:1,z:0},spec,project)
    const label=`${w}x${h} ${out}`
    assert.ok(Math.abs(box.cx-(drawn.left+drawn.width/2))<.5,`${label} centre x ${box.cx}`)
    assert.ok(Math.abs(box.cy-(drawn.top+drawn.height/2))<.5,`${label} centre y ${box.cy}`)
    assert.ok(Math.abs(box.width-drawn.width)<.5,`${label} width ${box.width} vs ${drawn.width}`)
    assert.ok(Math.abs(box.height-drawn.height)<.5,`${label} height ${box.height} vs ${drawn.height}`)
    assert.ok(Math.abs(box.angle)<1e-9,`${label} level`)
  }
  // Opacity is the only change: opaque while the background
  // clears, gone before the camera moves.
  assert.equal(eyesOpacity(0),1)
  assert.equal(eyesOpacity(INTRO_FADE.from),1)
  assert.ok(eyesOpacity(.2)>0&&eyesOpacity(.2)<1)
  assert.equal(eyesOpacity(INTRO_FADE.to),0)
  assert.equal(eyesOpacity(1),0)
})

test('lens spec follows person and outfit family', () => {
  assert.equal(lensSpec('spidermiles',outfit('miles')).family,'miles')
  assert.equal(lensSpec('peter',outfit('classicv2')).family,'baked')
  assert.equal(lensSpec('spidermiles',outfit('symbiotev2')).family,'baked')
  assert.equal(lensSpec('spidermiles',outfit('black-symbiote')).family,'black')
  assert.equal(lensSpec('nia',outfit('ghost-spider')).family,'generic')
  assert.equal(lensSpec('kai',outfit('moss')).family,'face')
  // Across wears the tall rounded oval (lensDacross) with a red rim,
  // not the baked angular polygon: taller than the baked pair, and
  // its drawn white outline is taller than it is wide.
  for(const id of ['across','acrossv2','acrossv3']){
    const spec=lensSpec('spidermiles',outfit(id))
    assert.equal(spec.family,'across',id);assert.equal(spec.trim,'#e60d1f',id)
    assert.ok(spec.halfH>.032&&spec.ry/spec.rx>1.5,id+' tall oval')
    const pts=lensPaths(spec)[1].white.slice(1,-2).split(' L')
      .map(p=>p.split(' ').map(Number))
    const w=Math.max(...pts.map(p=>p[0]))-Math.min(...pts.map(p=>p[0]))
    const h=Math.max(...pts.map(p=>p[1]))-Math.min(...pts.map(p=>p[1]))
    assert.ok(h/w>1.4,id+' drawn outline tall: '+w+'x'+h)
  }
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

test('Eyes Open always plays third person; saved first person waits for handoff', () => {
  // The hold is taken before the intro captures the camera field
  // the lens alignment is solved from, so alignment, body and arc
  // target are third person's even with first person saved. The
  // saved choice itself is never rewritten to force it.
  const holdAt=main.indexOf('game.lens.holdThirdPerson()')
  const fovAt=main.indexOf('fov:ctx.camera.fov')
  assert.ok(holdAt>0&&fovAt>holdAt,'held third person before the field is captured')
  assert.doesNotMatch(main,/expansionSettings\.set\('view'/,'saved view not overwritten')
  // Released only in the completion branch, after the camera is
  // back on the third-person gameplay target and before the intro
  // promise resolves into play -- never during settling, the fade
  // or the arc.
  const doneAt=main.indexOf('if(t>=1){')
  const releaseAt=main.indexOf('game.lens.releaseHeldView()')
  const resolveAt=main.indexOf('done.resolve()')
  assert.ok(doneAt>0&&releaseAt>doneAt&&resolveAt>releaseAt,
    'first person engages only once the animation completes')
  assert.equal((main.match(/game\.lens\.releaseHeldView\(\)/g)||[]).length,1,'one release point')
  assert.equal((main.match(/game\.lens\.holdThirdPerson\(\)/g)||[]).length,1,'one hold point')
})

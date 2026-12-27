import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createMotor} from '../src/game/motor.js'
import {markup as menu} from '../src/game/input/menu.js'
import {dance,DANCES} from '../src/player/dance.js'
import {dancer,arrows,switches,ends} from '../src/game/dances.js'

// The dance glide, the one thing a dance asks of the movement.
const beat=1/60,still={x:0,y:0}
const roof={tag:'building',x:0,y:-5,z:0,w:40,h:10,d:8}   // its top at 0, 4 m either way in z
function stand(shapes,z=0,yaw=0){
  const motor=createMotor({shapes})
  motor.reset([0,0,z],yaw,0)
  let t=0
  const step=(n,input)=>{for(let i=0;i<n;i++)motor.step(t+=beat,beat,{...still,...input},0,0)}
  step(30)
  return {motor,step}
}

test('without a glide a step is the same to the bit',()=>{
  const a=stand([roof]),b=stand([roof])
  for(const input of [{y:1},{y:1,run:true,x:.4},{},{y:-1},{jump:true,jumpDown:true},{}]){
    a.step(20,input)
    b.step(20,{...input,glide:0})
    assert.deepEqual(a.motor.position.toArray(),b.motor.position.toArray())
    assert.deepEqual(a.motor.velocity.toArray(),b.motor.velocity.toArray())
  }
})

test('a glide goes straight back at its own pace and keeps the heading',()=>{
  const {motor,step}=stand([roof])
  step(60,{glide:.6})
  assert(Math.abs(motor.position.z+.6)<.1&&Math.abs(motor.position.x)<1e-6,motor.position.toArray().join())
  assert.equal(motor.yaw,0)
})

test('a glide stops short of a roof edge, however long it lasts',()=>{
  const {motor,step}=stand([roof],-2)
  step(1200,{glide:.65})
  assert.equal(motor.action.mode,'ground')
  assert(motor.position.z>-3.6&&motor.position.z<-2.5,`z ${motor.position.z}`)
})

test('a glide into a wall stands at its foot and does not climb it',()=>{
  const wall={tag:'building',x:0,y:10,z:-3,w:40,h:20,d:2}   // its face at z = -2
  const {motor,step}=stand([roof,wall])
  step(600,{glide:.65})
  assert.equal(motor.action.mode,'ground')
  assert(motor.position.z>-1.7&&Math.abs(motor.position.y)<.02,motor.position.toArray().join())
})

// G dances at once; the Controls page lists it for every device
// (guide.test.mjs), the cue strips and README do not.
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

// A player's dance as the figure has it (player/index.js), on a rig that is
// never drawn: the dance only starts, stops and switches here.
function player(){
  const groove=dance({joints:{},legs:[],pose(){}})
  return {groove,toggleDance:groove.toggle,playDance:groove.play,
    get danceName(){return groove.current},get dancing(){return groove.active}}
}
function shelf(saved){
  const items=new Map(saved?[['swing-dance',saved]]:[])
  return {items,getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,String(v))}
}
function setup(saved,hint){
  const actor=player(),store=shelf(saved),notes=[],taken=[]
  const say=text=>{notes.push(text);return ()=>taken.push(text)}
  return {actor,store,notes,taken,moves:dancer({actor:()=>actor,say,storage:()=>store,hint})}
}

test('G dances at once, the first dance before any is chosen, and G again stops',()=>{
  assert.match(read('src/game/controls.js'),/KeyG:'dance'/)
  const {actor,store,notes,taken,moves}=setup()
  moves.toggle()
  assert.equal(actor.danceName,DANCES[0].id)
  assert(moves.on)
  assert.deepEqual(notes,[`${DANCES[0].label} · ← → to switch`])
  assert.equal(store.items.get('swing-dance'),DANCES[0].id)
  moves.toggle()
  assert(!actor.dancing&&!moves.on)
  assert.deepEqual(taken,notes,'the note goes as the dance stops')
})

test('G plays the dance last chosen in this browser',()=>{
  const {actor,moves}=setup('heart')
  moves.toggle()
  assert.equal(actor.danceName,'heart')
  // One this version does not know falls back to the first.
  const old=setup('tango')
  old.moves.toggle()
  assert.equal(old.actor.danceName,DANCES[0].id)
})

test('Left and Right switch the dance while one plays, round the list',()=>{
  const {actor,store,notes,moves}=setup()
  const ids=DANCES.map(d=>d.id)
  moves.step(1)
  assert(!actor.dancing,'no switch starts a dance')
  moves.toggle()
  for(let i=1;i<=ids.length;i++){
    moves.step(1)
    assert.equal(actor.danceName,ids[i%ids.length])
  }
  assert.equal(actor.danceName,ids[0],'past the last, the first')
  moves.step(-1)
  assert.equal(actor.danceName,ids.at(-1),'before the first, the last')
  assert.equal(store.items.get('swing-dance'),ids.at(-1),'the switch is kept for next time')
  assert.equal(notes.at(-1),`${DANCES.at(-1).label} · ← → to switch`)
  assert.equal(notes.length,ids.length+2)
})

test('while dancing the arrows switch the dance and leave the view alone',()=>{
  const keys=new Set(['ArrowLeft','ArrowUp'])
  assert.deepEqual(arrows(keys,false),{x:1,y:-1})
  assert.deepEqual(arrows(keys,true),{x:0,y:-1},'up and down still look')
  assert.deepEqual(arrows(new Set(['ArrowRight']),false),{x:-1,y:0})
  assert.deepEqual(arrows(new Set(['ArrowRight']),true),{x:0,y:0})
  assert.deepEqual(switches,{ArrowLeft:'previousDance',ArrowRight:'nextDance'})
  const controls=read('src/game/controls.js')
  assert.match(controls,/if \(config\.dancing && switches\[code\]\) return invoke\(switches\[code\]\)/)
  assert.match(controls,/arrows\(keys, !!config\.dancing\)/)
  assert(!/keys\.has\('ArrowLeft'\)/.test(controls),'the view reads the arrows only through arrows()')
  const main=read('src/main.js')
  assert.match(main,/previousDance\(\)\{if\(!state\.paused\)dancing\.step\(-1\)\}/)
  assert.match(main,/nextDance\(\)\{if\(!state\.paused\)dancing\.step\(1\)\}/)
})

test('a step, a jump or a swing stops the dance, and its note goes too',()=>{
  for(const input of [{x:1},{y:-1},{jump:true},{grip:true},{dive:true}])assert(ends(input),JSON.stringify(input))
  for(const input of [{},{x:0,y:0},{run:true},{walk:true}])assert(!ends(input),JSON.stringify(input))
  assert.match(read('src/game/play.js'),/if\(ends\(input\)\)actor\.toggleDance\(\)/)
  const {actor,taken,moves}=setup()
  moves.toggle()
  // As play.js does on a step.
  actor.toggleDance()
  assert.equal(taken.length,0)
  moves.watch()
  assert.equal(taken.length,1)
  // Off the ground, as a jump or a fall leaves it, the figure ends it too.
  moves.toggle()
  assert(actor.groove(1/60,false,0,false)===false&&!actor.dancing)
  moves.watch()
  assert.equal(taken.length,2)
})

test('no dance in the menu or the course maker, and none moves her in a race',()=>{
  const main=read('src/main.js')
  assert.match(main,/dance\(\)\{if\(!state\.paused&&!courses\?\.holds\)dancing\.toggle\(\)\}/)
  // The maker draws the frame itself: a dance playing as it opens stops.
  const holds=main.slice(main.indexOf('if(courses?.holds){'))
  assert.match(holds.slice(0,200),/dancing\.stop\(\)/)
  // Paused, the keyboard drops the arrows before they reach the dance.
  const controls=read('src/game/controls.js')
  assert(controls.indexOf('state.paused || !actions[code]')<controls.indexOf('switches[code]'))
  assert.match(read('src/game/play.js'),/if\(routes\.state==='idle'\)input\.glide=actor\.travel/)
})

test('the dance wheel is gone',()=>{
  assert.throws(()=>read('src/game/input/wheel.js'))
  for(const path of ['src/main.js','src/game/controls.js','src/game/input/controls.css','src/game/input/overlay.js'])
    assert(!/wheel/i.test(read(path)),path)
})

test('the cue strips, menu card and README do not mention the dance',()=>{
  // The strips over the play, for keys and for a gamepad, and the menu's own.
  const overlay=read('src/game/input/overlay.js')
  const strips=overlay.slice(overlay.indexOf('<div class="cue">'),overlay.indexOf('<div class="pad">'))
  assert(strips.includes('Hold to swing'))
  for(const mode of ['keys','touch','pad']){
    const card=menu({mode})
    assert(!/dance/i.test(strips+card),mode)
    assert(!/<kbd>G<\/kbd>|\$\{key\('G'\)\}/.test(strips+card),mode)
  }
  const keys=read('README.md').match(/Keyboard shortcuts:\n\n(\|[^\n]*\n)+/)[0]
  assert(keys.includes('| M |'))
  assert(!/dance|^\| G /im.test(keys))
})

test('a touch screen dances and emotes from its own buttons',()=>{
  // Touch was the one device with no way to emote or dance at all:
  // no button, and no Controls row to find one by.
  const overlay=read('src/game/input/overlay.js')
  const pad=overlay.slice(overlay.indexOf('<div class="pad">'),overlay.indexOf('<div class="corner"'))
  assert.match(pad,/touch\('emote','[^']+','Emote'\)/)
  assert.match(pad,/touch\('dance','Dance on or off','Dance'\)/)
  // The buttons are held roles controls.js reads on the press: Dance
  // toggles as G does, Emote cycles the four and, while a dance
  // plays, switches it as Right does.
  const controls=read('src/game/controls.js')
  assert.match(controls,/emote:emoteButton, dance:danceButton/)
  assert.match(controls,/if \(config\.dancing\) invoke\('nextDance'\)/)
  assert.match(controls,/emoteQueued = emoteCycle\[emoteNext\+\+ % emoteCycle\.length\]/)
  assert.match(controls,/const emoteCycle = \['wave','point','selfie','thumbs'\]/)
  assert.match(controls,/if \(danceButton\.tick\(\) && !danceWas\) invoke\('dance'\)/)
  // Their slots in the cluster, and marks to read them by.
  const css=read('src/game/input/controls.css')
  assert.match(css,/\[data-hold="emote"\] \{right:calc\(var\(--bx\) \+ 162px/)
  assert.match(css,/\[data-hold="dance"\] \{right:calc\(var\(--bx\) \+ 162px/)
  const ink=read('src/game/input/ink.js')
  assert.match(ink,/emote: '</); assert.match(ink,/dance: '</)
  // The note names the touch switch, not the arrow keys.
  const {notes,moves}=setup(null,()=>'Emote button for the next dance')
  moves.toggle()
  assert.deepEqual(notes,[`${DANCES[0].label} · Emote button for the next dance`])
  assert.match(read('src/main.js'),/ui\.device==='touch'\?'Emote button for the next dance'/)
})

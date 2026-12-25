import test from 'node:test'
import assert from 'node:assert/strict'
import { gamepad } from '../src/game/input/gamepad.js'
import { trainPrompt } from '../src/expansion/subway.js'
import { createInspectionState, inspectionPrompt } from '../src/expansion/inspection.js'

function rig({paused=false, mapping='standard'}={}) {
  const listeners=[], invoked=[], frames=[], nav=[], axesCalls=[]
  const held={}
  for (const k of ['grip','jump','dive','attack','webShot','throwProp','gadget','tripWeb','dodge'])
    held[k]={v:false,set(s,on){this.v=!!on}}
  const state={paused,dancing:false}
  const ui={device:'gamepad',activity(){},unplug(){},
    navigate:s=>nav.push(s),padAxes:(...a)=>axesCalls.push(a)}
  const g={index:0,connected:true,mapping,axes:[0,0,0,0],
    buttons:Array.from({length:17},()=>({pressed:false,value:0}))}
  const saved={navigator:globalThis.navigator,document:globalThis.document,window:globalThis.window,
    raf:globalThis.requestAnimationFrame,cancel:globalThis.cancelAnimationFrame,now:performance.now}
  let clock=1000
  performance.now=()=>clock
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[g]},configurable:true,writable:true})
  Object.assign(globalThis,{document:{hasFocus:()=>true},window:{},
    requestAnimationFrame:fn=>frames.push(fn),cancelAnimationFrame(){}})
  const pad=gamepad((t,type,fn)=>listeners.push({type,fn}),state,held,ui,a=>invoked.push(a))
  listeners.find(l=>l.type==='gamepadconnected')?.fn({gamepad:g})
  const frame=()=>frames.shift()()
  const set=(i,on=true)=>{g.buttons[i]={pressed:on,value:on?1:0}}
  const press=i=>{set(i);frame();set(i,false);frame()}
  const chord=(...is)=>{is.forEach(i=>set(i));frame();is.forEach(i=>set(i,false));frame()}
  return {pad,held,state,invoked,nav,axesCalls,g,frame,set,press,chord,
    advance(ms){clock+=ms},
    restore(){
      Object.defineProperty(globalThis,'navigator',{value:saved.navigator,configurable:true,writable:true})
      Object.assign(globalThis,{document:saved.document,window:saved.window,
        requestAnimationFrame:saved.raf,cancelAnimationFrame:saved.cancel})
      performance.now=saved.now
    }}
}

test('non-standard pads are adopted, View tap toggles view and hold restarts',()=>{
  const r=rig({mapping:''})
  try{
    r.press(8)
    assert.ok(r.invoked.includes('toggleView'))
    assert.ok(!r.invoked.includes('reset'))
    r.set(8); r.frame(); r.advance(700); r.frame()
    assert.ok(r.invoked.includes('reset'))
    r.set(8,false); r.frame()
  } finally { r.restore() }
})

test('LT chords cover flips, dance, leaderboard, hide, walk; bare buttons keep jobs',()=>{
  const r=rig()
  try{
    r.chord(6,0); r.chord(6,1); r.chord(6,3); r.chord(6,9); r.chord(6,11)
    for (const a of ['flipFront','flipBack','dance','leaderboard','hide'])
      assert.ok(r.invoked.includes(a),a)
    assert.equal(r.held.jump.v,false)
    r.chord(6,10); assert.equal(r.pad.walk,true)
    r.press(0); assert.equal(r.held.jump.v,false) // released again
    r.set(0); r.frame(); assert.equal(r.held.jump.v,true); r.set(0,false); r.frame()
    r.chord(6,2); assert.equal(r.held.throwProp.v,false)
    r.set(6); r.set(2); r.frame(); assert.equal(r.held.throwProp.v,true)
    r.set(6,false); r.set(2,false); r.frame()
  } finally { r.restore() }
})

test('paused: left stick navigates with repeat, right stick scrolls, X is map-clear step',()=>{
  const r=rig({paused:true})
  try{
    r.g.axes=[0,1,0,.8]; r.frame()
    assert.deepEqual(r.nav,[2])
    assert.ok(r.axesCalls.length>=1)
    r.advance(500); r.frame()
    assert.deepEqual(r.nav,[2,2])
    r.g.axes=[0,0,0,0]; r.frame()
    r.press(2); assert.ok(r.nav.includes(4))
    r.press(4); assert.ok(r.nav.includes(-3))
    r.press(5); assert.ok(r.nav.includes(3))
  } finally { r.restore() }
})

test('train and inspection prompts name pad buttons',()=>{
  assert.match(trainPrompt({nearest:'Harbor',device:'gamepad'}),/Jump \(A\)/)
  assert.match(trainPrompt({nearest:'Harbor',device:'keyboard'}),/Jump \(Space\)/)
  const s=createInspectionState()
  assert.match(inspectionPrompt(s,{near:true,firstPerson:true,device:'gamepad'}),/press RT/)
  assert.match(inspectionPrompt(s,{near:true,firstPerson:false,device:'gamepad'}),/tap View/)
})

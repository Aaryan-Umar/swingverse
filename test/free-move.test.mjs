import test from 'node:test'
import assert from 'node:assert/strict'
import {createFreeMove,locomotionBlend,swingPose,vaultable,shouldDodge,
  CLIP_SLOTS,EMOTES} from '../src/player/free-move.js'

const sample = over => ({mode:'ground',speed:0,vy:0,yaw:0,localX:0,localZ:0,
  narrow:false,anchored:false,tension:0,catchAge:Infinity,
  releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,impact:0,
  ...over})
const input = over => ({x:0,y:0,...over})
const run = (fm,seconds,s,i) => {
  let state
  for (let t = 0; t < seconds; t += 1/60) state = fm.update(1/60,s,i)
  return state
}

test('locomotion tiers follow motor paces', () => {
  assert.equal(locomotionBlend(0).tier,'idle')
  assert.equal(locomotionBlend(2.55,0,2.55).tier,'walk')
  assert.equal(locomotionBlend(7.6,0,7.6).tier,'jog')
  assert.equal(locomotionBlend(17.4,0,17.4).tier,'sprint')
  assert.ok(locomotionBlend(2.55,0,2.55).walk > .8)
  assert.ok(locomotionBlend(17.4,0,17.4).sprint > .9)
})
test('strafe and backpedal are directional', () => {
  const right = locomotionBlend(5,5,0)
  assert.ok(right.strafe > .9 && right.strafeSide === 1 && right.backpedal < .1)
  const left = locomotionBlend(5,-5,0)
  assert.ok(left.strafeSide === -1)
  const back = locomotionBlend(3,0,-3)
  assert.ok(back.backpedal > .9 && back.forward === 0)
  const diag = locomotionBlend(5,3.5,3.5)
  assert.ok(diag.strafe > .5 && diag.forward > .5)
})
test('vaultable window', () => {
  const base = {top:.8,bottom:-.5,clearBeyond:true,speed:6,jumpPressed:false}
  assert.equal(vaultable(base),true)
  assert.equal(vaultable({...base,top:1.6}),false)
  assert.equal(vaultable({...base,top:.3}),false)
  assert.equal(vaultable({...base,clearBeyond:false}),false)
  assert.equal(vaultable({...base,speed:1}),false)
  assert.equal(vaultable({...base,speed:1.5,jumpPressed:true}),true)
})
test('dodge only on foot, unanchored', () => {
  assert.equal(shouldDodge({mode:'ground',speed:0,dodgePressed:true,anchored:false}),true)
  assert.equal(shouldDodge({mode:'air',speed:9,dodgePressed:true,anchored:false}),false)
  assert.equal(shouldDodge({mode:'ground',speed:0,dodgePressed:true,anchored:true}),false)
})
test('swing pose weights: catch, tension, release, land prep', () => {
  const caught = swingPose({mode:'swing',anchored:true,tension:.9,catchAge:.05})
  assert.ok(caught.catch > .8)
  const loaded = swingPose({mode:'swing',anchored:true,tension:.9,catchAge:.8})
  assert.ok(loaded.tension > .8 && loaded.catch < .1)
  const released = swingPose({mode:'air',anchored:false,releaseAge:.1,vy:8})
  assert.ok(released.release > .7)
  const falling = swingPose({mode:'air',anchored:false,vy:-14,touchdown:.2})
  assert.ok(falling.landPrep > .5)
  const diving = swingPose({mode:'air',anchored:false,dive:true,vy:-20})
  assert.equal(diving.dive,1)
})
test('crouch hold and tap-latch', () => {
  const fm = createFreeMove()
  let st = run(fm,.5,sample(),input({crouch:true}))
  assert.ok(st.crouch > .9 && st.crouching)
  st = run(fm,.5,sample(),input())
  assert.ok(st.crouch < .1) // long hold releases
  run(fm,.12,sample(),input({crouch:true}))
  st = run(fm,.5,sample(),input())
  assert.ok(st.crouch > .9) // tap latched on
  run(fm,.12,sample(),input({crouch:true}))
  st = run(fm,.5,sample(),input())
  assert.ok(st.crouch < .1) // tap latched off
  run(fm,.12,sample(),input({crouch:true}))
  st = run(fm,.3,sample({mode:'air',speed:9}),input())
  assert.equal(st.crouching,false) // air clears latch
})
test('emotes start still, cancel on move, picker picks by direction', () => {
  const fm = createFreeMove()
  let st = run(fm,.4,sample(),input({emote:'wave'}))
  assert.equal(st.emote,'wave'); assert.ok(st.emoteWeight > .5)
  st = run(fm,.2,sample({speed:4,localZ:4}),input({y:1}))
  assert.equal(st.emote,null)
  const fm2 = createFreeMove()
  st = run(fm2,.3,sample(),input({emoteHold:true,x:1,y:0}))
  assert.equal(st.emote,'point')
  const fm3 = createFreeMove()
  st = run(fm3,.3,sample(),input({emoteHold:true,x:0,y:-1}))
  assert.equal(st.emote,'thumbs')
  for (const e of EMOTES) assert.ok(CLIP_SLOTS.includes('emote_'+e))
})
test('idle tiers, perch, turn in place', () => {
  const fm = createFreeMove()
  assert.equal(run(fm,5,sample(),input()).idleTier,1)
  assert.equal(run(fm,5,sample(),input()).idleTier,2)
  assert.equal(run(fm,8,sample(),input()).idleTier,3)
  const fm2 = createFreeMove()
  const st = run(fm2,2,sample({narrow:true}),input())
  assert.ok(st.perch > .8)
  const fm3 = createFreeMove()
  let yaw = 0,turned
  for (let i = 0; i < 40; i++) {
    yaw += .05
    turned = fm3.update(1/60,sample({yaw,speed:.4}),input())
  }
  assert.ok(turned.turn > .5 && turned.turnSide === 1)
})
test('jump coil from crouch, land recover from impact', () => {
  const fm = createFreeMove()
  run(fm,.12,sample(),input({crouch:true}))
  run(fm,.4,sample(),input())
  let st = fm.update(1/60,sample({mode:'jump',speed:6,vy:12}),input())
  assert.ok(st.jumpCoil > .7)
  st = fm.update(1/60,sample({mode:'land',speed:8,impact:26}),input())
  assert.ok(st.landRecover > .8)
})

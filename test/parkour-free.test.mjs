import test from 'node:test'
import assert from 'node:assert/strict'
import {createParkour} from '../src/expansion/parkour.js'

function fakeMotor(shapes=[]) {
  const position = {x:0,y:0,z:0}
  const velocity = {x:0,y:0,z:0,set(x,y,z){this.x=x;this.y=y;this.z=z},
    length(){return Math.hypot(this.x,this.y,this.z)}}
  return {position,velocity,yaw:0,action:{mode:'ground',anchor:null,
    tension:0,catchAge:Infinity,releaseAge:Infinity,clearance:0},
    geo:{query:(x0,z0,x1,z1,out)=>{out.length=0;out.push(...shapes);return out},
      overlap:(s,x,z,r)=>Math.abs(x-s.x)<s.w/2+r && Math.abs(z-s.z)<s.d/2+r,
      top:s=>s.maxY}}
}
const ctx = {actor:{root:{rotation:{x:0,z:0},position:{y:0}}}}
const input = over => ({x:0,y:0,...over})

test('dodge roll bursts along the stick, sideways included', () => {
  const motor = fakeMotor()
  const parkour = createParkour(ctx,{motor})
  parkour.before(1/60,input({dodge:true,x:1,y:0}))
  assert.ok(Math.hypot(motor.velocity.x,motor.velocity.z) > 9)
  assert.ok(parkour.rolling)
  // Facing yaw 0 (+Z), right is -X in this rig's frame.
  assert.ok(motor.velocity.x < -9)
})
test('crouch slows input to a walk and cancels sprint', () => {
  const motor = fakeMotor()
  const parkour = createParkour(ctx,{motor})
  const inp = input({crouch:true,y:1,run:true})
  for (let i = 0; i < 30; i++) parkour.before(1/60,inp)
  assert.equal(inp.walk,true); assert.equal(inp.run,false)
  assert.ok(parkour.free.crouch > .8)
  assert.equal(motor.action.free,parkour.free)
})
test('vault triggers over a low clear obstacle and lands beyond it', () => {
  // Facing +Z at speed; a waist-high crate at z=1, clear beyond.
  const crate = {x:0,z:1,w:2,d:.6,minY:-.2,maxY:.85,player:true,tag:'prop'}
  const motor = fakeMotor([crate])
  motor.velocity.z = 7
  const parkour = createParkour(ctx,{motor})
  parkour.before(1/60,input({y:1,run:true}))
  assert.ok(parkour.vaulting)
  let peak = 0
  for (let i = 0; i < 40 && parkour.vaulting; i++) {
    parkour.after(1/60,input({y:1}))
    peak = Math.max(peak,motor.position.y)
    parkour.before(1/60,input({y:1}))
  }
  assert.ok(peak > 1)
  assert.ok(motor.position.z > 1.4)
  assert.equal(motor.position.y,0)
})
test('no vault into a tall wall or blocked landing', () => {
  const wall = {x:0,z:1,w:4,d:.6,minY:0,maxY:6,player:true,tag:'building'}
  const motor = fakeMotor([wall]); motor.velocity.z = 8
  const parkour = createParkour(ctx,{motor})
  parkour.before(1/60,input({y:1,run:true}))
  assert.equal(parkour.vaulting,false)
})
test('strafe facing holds yaw while moving sideways', () => {
  const motor = fakeMotor(); motor.yaw = 1
  const parkour = createParkour(ctx,{motor})
  parkour.before(1/60,input({strafe:true,x:1,y:0}))
  motor.yaw = 2.4 // motor tried to face travel
  motor.velocity.x = 5
  parkour.after(1/60,input({strafe:true,x:1,y:0}))
  assert.ok(Math.abs(motor.yaw-1) < Math.abs(2.4-1))
})
test('emote zeroes movement input while it plays', () => {
  const motor = fakeMotor()
  const parkour = createParkour(ctx,{motor})
  const inp = input({emote:'selfie'})
  parkour.before(1/60,inp)
  assert.equal(parkour.free.emote,'selfie')
  const inp2 = input({x:0,y:0})
  parkour.before(1/60,inp2)
  assert.equal(inp2.x,0); assert.equal(inp2.y,0)
})
test('sprint plus crouch slides and bleeds speed', () => {
  const motor = fakeMotor(); motor.velocity.z = 16
  const parkour = createParkour(ctx,{motor})
  parkour.before(1/60,input({crouch:true,y:1,run:true}))
  assert.ok(parkour.free.slide > .9)
  const before = motor.velocity.z
  parkour.after(1/60,input({y:1}))
  assert.ok(motor.velocity.z < before)
})

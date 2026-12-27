import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createAnimOverlay} from '../src/player/anim-overlay.js'
import {createFreeMove} from '../src/player/free-move.js'
import * as supa from '../src/player/supavoxel-clips.js'
import * as mixamo from '../src/player/mixamo-clips.js'
import {STRIDE_CONTROLS,STRIDE_PRESETS,strideSettings,stridePose}
  from '../src/player/stride-settings.js'
import {applyNpcClip,poseFigure} from '../src/expansion/npc-figure.js'

function rig() {
  const root = new T.Group(), bones = []
  const make = (name,parent,pos=[0,0,0]) => {
    const b = new T.Bone(); b.name = name; b.position.set(...pos)
    parent.add(b); bones.push(b); return b
  }
  const hip = make('hip',root,[0,.95,0])
  const s1=make('spine_01',hip,[0,.15,0]),s2=make('spine_02',s1,[0,.15,0])
  const s3=make('spine_03',s2,[0,.15,0]),neck=make('neck',s3,[0,.12,0])
  make('head',neck,[0,.1,0])
  for (const [side,sgn] of [['_l',1],['_r',-1]]) {
    const sh=make('shoulder'+side,s3,[sgn*.08,.05,0])
    const ua=make('upperarm'+side,sh,[sgn*.09,0,0])
    const la=make('lowerarm'+side,ua,[sgn*.23,-.16,0])
    make('hand'+side,la,[sgn*.21,-.15,0])
    const ul=make('upperleg'+side,hip,[sgn*.1,-.05,0])
    const ll=make('lowerleg'+side,ul,[0,-.42,0])
    const ft=make('foot'+side,ll,[0,-.42,0])
    make('ball'+side,ft,[0,-.05,.12])
  }
  root.updateMatrixWorld(true)
  return {root,bones,hip}
}
const action = over => ({mode:'ground',hand:1,tension:0,catchAge:Infinity,
  releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,speed:0,
  velocity:{x:0,y:0,z:0},age:0,impact:0,...over})
const poseDown = bones => {
  for (const [n,sgn] of [['upperarm_l',1],['upperarm_r',-1]])
    bones.find(b => b.name === n).quaternion
      .setFromAxisAngle(new T.Vector3(0,0,1),sgn*-.95)
}
function drive(overlay,bones,hip,root,over,mutate,frames=180) {
  const fm = createFreeMove()
  for (let i = 0; i < frames; i++) {
    fm.state.tick = i; hip.position.set(0,.95,0); poseDown(bones)
    mutate?.(fm.state)
    overlay.apply(i/60,1/60,action({...over,free:fm.state}),false)
    root.updateMatrixWorld(true)
  }
  return fm
}
const pos = (bones,n) => bones.find(b => b.name === n)
  .getWorldPosition(new T.Vector3())

test('supavoxel bake covers locomotion, combat and NPC slots', () => {
  const clips = supa.SUPAVOXEL_CLIPS
  for (const name of ['idle','walk','run','sprint','strafe_l','strafe_r',
    'backpedal','turn','crouch','crouchwalk','jump','fall','land','roll',
    'climb','climbup','hang','vault','swim','sit','talk','wave','flip',
    'slide','wallrun','crawl','swing',
    'jab','cross','hook','roundhouse','sweep','launcher','counter',
    'finisher','groundPound','airKick','webStrike','webYank','guard',
    'hit','death','shoot',
    'npc_idle','npc_phone','npc_walk_relaxed','npc_walk_female',
    'npc_walk_texting','npc_cheer','npc_clap','npc_sit_talk','npc_hurt'])
    assert.ok(clips[name],name)
  assert.deepEqual(supa.SUPAVOXEL_BONES,mixamo.MIXAMO_BONES)
  // Same packed format as the Mixamo bake: int16 quats + hip mm.
  for (const [name,c] of Object.entries(clips)) {
    assert.equal(Buffer.from(c.data,'base64').length,
      c.frames*supa.SUPAVOXEL_BONES.length*4*2,name)
    assert.equal(Buffer.from(c.hip,'base64').length,c.frames*3*2,name)
    assert.ok(Math.abs(c.dur-c.frames/c.fps) < .01,name)
    const bytes = Buffer.from(c.data,'base64')
    const q = new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2)
    for (let f = 0; f < c.frames; f += 7) {
      const o = f*supa.SUPAVOXEL_BONES.length*4
      const len = Math.hypot(q[o],q[o+1],q[o+2],q[o+3])/32767
      assert.ok(Math.abs(len-1) < .02,`${name} frame ${f} quat ${len}`)
    }
  }
})

test('supavoxel source plays actual clips: idle arms down, jab forward', () => {
  const {root,bones,hip} = rig()
  const overlay = createAnimOverlay(bones,root,supa)
  overlay.setSource('supavoxel')
  assert.equal(overlay.source,'supavoxel')
  drive(overlay,bones,hip,root,{},f => {
    f.loco = {idle:1,walk:0,jog:0,sprint:0,strafe:0,backpedal:0,
      strafeSide:0,dirAngle:0}
  })
  const dir = pos(bones,'lowerarm_l').sub(pos(bones,'upperarm_l')).normalize()
  assert.ok(dir.y < -.75,`idle upperarm_l dir y ${dir.y}`)
  // Combat clip: at strike progress the right hand is well forward
  // of the shoulder (the procedural pose alone is faded under it).
  drive(overlay,bones,hip,root,
    {combat:{name:'jab',u:.375,wind:.1,strike:1,recover:0,side:1}},
    f => { f.loco = {idle:1,walk:0,jog:0,sprint:0,strafe:0,
      backpedal:0,strafeSide:0,dirAngle:0} })
  const hand = pos(bones,'hand_l'), shoulder = pos(bones,'shoulder_l')
  assert.ok(hand.z-shoulder.z > .25,
    `jab hand forward at hit frame ${hand.z-shoulder.z}`)
  for (const b of bones) assert.ok(Number.isFinite(b.quaternion.w))
  // Switching back to Mixamo restores its clips on the same overlay.
  overlay.setSource('mixamo')
  drive(overlay,bones,hip,root,{},f => {
    f.loco = {idle:1,walk:0,jog:0,sprint:0,strafe:0,backpedal:0,
      strafeSide:0,dirAngle:0}
  })
  const dir2 = pos(bones,'lowerarm_l').sub(pos(bones,'upperarm_l')).normalize()
  assert.ok(dir2.y < -.75,`mixamo idle upperarm_l dir y ${dir2.y}`)
})

test('stride controls mirror the published API ranges and defaults', () => {
  const byId = Object.fromEntries(STRIDE_CONTROLS.map(c => [c.id,c]))
  for (const id of ['weight','handling','cadence','swing','bank','stride',
    'posture','bounce','lean','presentation','height','build',
    'proportions','footwork','elbow','carriage','energy','swagger',
    'confidence','relax','pace'])
    assert.ok(byId[id],id)
  assert.deepEqual([byId.weight.min,byId.weight.max,byId.weight.default],
    [-1,1,0])
  assert.deepEqual([byId.handling.min,byId.handling.max,byId.handling.default],
    [0,1,1])
  assert.deepEqual([byId.height.min,byId.height.max,byId.height.default],
    [145,207,175])
  // Validation clamps, snaps to step and drops unknown ids.
  const s = strideSettings({weight:5,cadence:.13,height:999,bogus:1,
    lean:'x'})
  assert.equal(s.weight,1)
  assert.equal(s.cadence,.15)
  assert.equal(s.height,207)
  assert.equal(s.lean,0)
  assert.ok(!('bogus' in s))
  assert.deepEqual(strideSettings(),Object.fromEntries(
    STRIDE_CONTROLS.map(c => [c.id,c.default])))
})

test('stride presets are tuned distinctly for ground, vault and climb', () => {
  const {ground,vault,climb} = STRIDE_PRESETS
  for (const preset of [ground,vault,climb])
    assert.deepEqual(preset,strideSettings(preset))
  assert.ok(vault.energy > ground.energy && vault.stride > ground.stride)
  assert.ok(climb.cadence < ground.cadence && climb.weight > ground.weight)
  assert.ok(climb.bounce < ground.bounce)
  assert.ok(ground.handling >= .8) // responsive everyday handling
})

test('stride pose shaping responds to weight, lean, bank and handling', () => {
  const base = STRIDE_PRESETS.ground
  const light = stridePose(strideSettings({...base,weight:-1}),
    {speed:8,phase:0})
  const heavy = stridePose(strideSettings({...base,weight:1}),
    {speed:8,phase:0})
  assert.ok(heavy.cadenceHz < light.cadenceHz,'heavy steps slower')
  assert.ok(heavy.hipBob < light.hipBob,'heavy dips deeper')
  const slow = stridePose(base,{speed:1,phase:1})
  const fast = stridePose(base,{speed:13,phase:1})
  assert.ok(fast.torsoLean > slow.torsoLean,'lean grows with speed')
  assert.ok(fast.armSwing > slow.armSwing)
  assert.ok(stridePose(base,{speed:8,turn:1}).bank > 0)
  assert.ok(stridePose(base,{speed:8,turn:-1}).bank < 0)
  assert.ok(stridePose(strideSettings({handling:1}),{speed:8}).blendRate >
    stridePose(strideSettings({handling:0}),{speed:8}).blendRate)
  for (const v of Object.values(fast)) assert.ok(Number.isFinite(v))
})

test('stride source shapes ground, vault and climb without NaN', () => {
  for (const [over,mutate] of [
    [{speed:13},f => { f.loco = {idle:0,walk:0,jog:0,sprint:1,strafe:0,
      backpedal:0,strafeSide:0,dirAngle:0} }],
    [{speed:6},f => { f.vaulting = true; f.vault = .45
      f.loco = {idle:0,walk:0,jog:1,sprint:0,strafe:0,backpedal:0,
        strafeSide:0,dirAngle:0} }],
    [{mode:'wall',speed:2,velocity:{x:0,y:.5,z:0}},
      f => { f.climbPhase = 1.2 }]
  ]) {
    const {root,bones,hip} = rig()
    const overlay = createAnimOverlay(bones,root,mixamo)
    overlay.setSource('stride')
    drive(overlay,bones,hip,root,over,mutate)
    for (const b of bones)
      assert.ok([b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w]
        .every(Number.isFinite),b.name)
  }
})

function npcFig() {
  const defs = {hips:[null,[0,.93,0]],torso:['hips',[0,.16,0]],
    head:['torso',[0,.5,.03]],
    upperArmL:['torso',[.19,.3,0]],forearmL:['upperArmL',[.04,-.25,0]],
    upperArmR:['torso',[-.19,.3,0]],forearmR:['upperArmR',[-.04,-.25,0]],
    thighL:['hips',[.11,-.01,0]],calfL:['thighL',[0,-.42,0]],
    footL:['calfL',[0,-.43,0]],thighR:['hips',[-.11,-.01,0]],
    calfR:['thighR',[0,-.42,0]],footR:['calfR',[0,-.43,0]]}
  const bones = {}, root = new T.Group()
  for (const [n,[par,p]] of Object.entries(defs)) {
    const b = new T.Bone(); b.name = n; b.position.set(...p)
    ;(par ? bones[par] : root).add(b); bones[n] = b
  }
  return {fig:{bones,baseHipsY:.93,spec:{height:1.75,build:1,body:'masc',
    stoop:0}},root,bones}
}

test('npc figures pose from supavoxel clips', () => {
  const {fig,root,bones} = npcFig()
  assert.equal(applyNpcClip(fig,'walk',.4,.95,supa),true)
  root.updateMatrixWorld(true)
  const elbow = bones.forearmL.getWorldPosition(new T.Vector3())
  const shoulder = bones.upperArmL.getWorldPosition(new T.Vector3())
  assert.ok(elbow.y < shoulder.y-.1,'walk arm hangs down')
  assert.equal(applyNpcClip(fig,'death',4.2,.97,supa),true)
  root.updateMatrixWorld(true)
  assert.ok(bones.hips.position.y < .35,
    `death hips low ${bones.hips.position.y}`)
  assert.equal(applyNpcClip(fig,'nope',0,1,supa),false)
  for (const b of Object.values(bones))
    assert.ok(Number.isFinite(b.quaternion.w))
})

test('npc poseFigure stays procedural outside Dev supavoxel mode', () => {
  const {fig,bones} = npcFig()
  poseFigure(fig,'idle',1.3,1)
  assert.ok(Number.isFinite(bones.torso.rotation.x))
  assert.ok(Math.abs(bones.hips.position.y-.93) < .05)
})

test('hybrid is the default source: best clip per slot', () => {
  const {root,bones,hip} = rig()
  const overlay = createAnimOverlay(bones,root,supa)
  assert.equal(overlay.source,'hybrid','best-per-move by default')
  drive(overlay,bones,hip,root,
    {combat:{name:'jab',u:.375,wind:.1,strike:1,recover:0,side:1}},
    f => { f.loco = {idle:1,walk:0,jog:0,sprint:0,strafe:0,
      backpedal:0,strafeSide:0,dirAngle:0} })
  const hand = pos(bones,'hand_l'), shoulder = pos(bones,'shoulder_l')
  assert.ok(hand.z-shoulder.z > .25,
    `hybrid jab uses the combat clip, hand forward ${hand.z-shoulder.z}`)
  for (const b of bones) assert.ok(Number.isFinite(b.quaternion.w))
})

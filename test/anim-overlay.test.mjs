import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createAnimOverlay} from '../src/player/anim-overlay.js'
import {createFreeMove} from '../src/player/free-move.js'

function rig() {
  const root = new T.Group()
  const bones = []
  const make = (name,parent,y=0) => {
    const b = new T.Bone(); b.name = name; b.position.y = y
    parent.add(b); bones.push(b); return b
  }
  const hip = make('hip',root,.95)
  const s1 = make('spine_01',hip,.15), s2 = make('spine_02',s1,.15)
  const s3 = make('spine_03',s2,.15), neck = make('neck',s3,.12)
  make('head',neck,.1)
  for (const side of ['_l','_r']) {
    const sh = make('shoulder'+side,s3,.05)
    const ua = make('upperarm'+side,sh), la = make('lowerarm'+side,ua,-.28)
    make('hand'+side,la,-.26)
    const ul = make('upperleg'+side,hip,-.05)
    const ll = make('lowerleg'+side,ul,-.42)
    make('foot'+side,ll,-.42); make('ball'+side,bones.at(-1),-.05)
  }
  root.updateMatrixWorld(true)
  return {root,bones,hip}
}
const action = over => ({mode:'ground',hand:1,tension:0,catchAge:Infinity,
  releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,speed:0,
  velocity:{x:0,y:0,z:0},...over})

test('crouch overlay lowers hips and folds knees', () => {
  const {root,bones,hip} = rig()
  const fm = createFreeMove()
  for (let i = 0; i < 40; i++)
    fm.update(1/60,{mode:'ground',speed:0,vy:0,yaw:0,localX:0,localZ:0,
      narrow:false,anchored:false,tension:0,catchAge:Infinity,
      releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,impact:0},
      {x:0,y:0,crouch:true})
  const overlay = createAnimOverlay(bones,root)
  const before = hip.position.y
  assert.equal(overlay.apply(1,1/60,action({free:fm.state}),false),true)
  assert.ok(hip.position.y < before-.25)
  const knee = bones.find(b => b.name === 'lowerleg_l')
  assert.ok(Math.abs(knee.quaternion.x) > .2)
  for (const b of bones) assert.ok(Number.isFinite(b.quaternion.w))
})
test('emote and swing catch move the right arm, idle does not', () => {
  const {root,bones} = rig()
  const overlay = createAnimOverlay(bones,root)
  assert.equal(overlay.apply(0,1/60,action(),false),false)
  const fm = createFreeMove()
  fm.state.emote = 'wave'; fm.state.emoteWeight = 1; fm.state.emoteAge = .6
  overlay.apply(1,1/60,action({free:fm.state}),false)
  const arm = bones.find(b => b.name === 'upperarm_r')
  assert.ok(arm.quaternion.angleTo(new T.Quaternion()) > 1)
  const r2 = rig()
  createAnimOverlay(r2.bones,r2.root).apply(1,1/60,
    action({mode:'swing',anchor:{},tension:.9,catchAge:.05,speed:25}),false)
  const freeArm = r2.bones.find(b => b.name === 'upperarm_r')
  assert.ok(freeArm.quaternion.angleTo(new T.Quaternion()) > .5)
})
test('vault, flip and dive poses apply without NaN', () => {
  for (const over of [
    {free:{vaulting:true,vault:.5,loco:null}},
    {mode:'air',flip:'front',speed:20,velocity:{x:0,y:5,z:0}},
    {mode:'air',dive:true,speed:30,velocity:{x:0,y:-20,z:0}}
  ]) {
    const {root,bones} = rig()
    assert.equal(createAnimOverlay(bones,root)
      .apply(2,1/60,action(over),false),true)
    for (const b of bones)
      assert.ok([b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w]
        .every(Number.isFinite))
  }
})
test('baked Mixamo clips drive idle, walk and wave', async () => {
  const clips = await import('../src/player/mixamo-clips.js')
  assert.ok(Object.keys(clips.MIXAMO_CLIPS).length >= 21)
  for (const name of ['idle','walk','run','wave','talk','sit','jump','fall',
    'crouch','climb','climbup','hang','vault','roll','strafe_l','sprint',
    'turn','swing','flip','land','strafe_r'])
    assert.ok(clips.MIXAMO_CLIPS[name],name)
  const {createFreeMove} = await import('../src/player/free-move.js')
  const fm = createFreeMove()
  const sample = {mode:'ground',speed:0,vy:0,yaw:0,localX:0,localZ:0,
    narrow:false,anchored:false,tension:0,catchAge:Infinity,
    releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,impact:0}
  const {root,bones} = rig()
  const overlay = createAnimOverlay(bones,root,clips)
  let moved = false
  for (let i = 0; i < 90; i++) {
    fm.state.tick = i
    fm.update(1/60,sample,{x:0,y:0})
    moved = overlay.apply(i/60,1/60,action({free:fm.state}),false) || moved
    root.updateMatrixWorld(true)
  }
  assert.ok(moved)
  const arm = bones.find(b => b.name === 'upperarm_l')
  assert.ok(arm.quaternion.angleTo(new T.Quaternion()) > .05)
  for (const b of bones) assert.ok(Number.isFinite(b.quaternion.w))
})
test('clips loading after the solver poses still hang arms at idle', async () => {
  // Regression: setClips aligned from live world positions, but clips
  // load async — by then the solver has posed arms down, so alignment
  // rotated every clip's arms back out sideways (bent T-pose, claw
  // hands). Alignment must come from bind positions captured at
  // creation. A-pose rig, like the game skeleton.
  const root = new T.Group(), bones = []
  const make = (name,parent,pos=[0,0,0]) => {
    const b = new T.Bone(); b.name = name; b.position.set(...pos)
    parent.add(b); bones.push(b); return b
  }
  const hip = make('hip',root,[0,.95,0])
  const s1 = make('spine_01',hip,[0,.15,0]), s2 = make('spine_02',s1,[0,.15,0])
  const s3 = make('spine_03',s2,[0,.15,0]), neck = make('neck',s3,[0,.12,0])
  make('head',neck,[0,.1,0])
  for (const [side,sgn] of [['_l',1],['_r',-1]]) {
    const sh = make('shoulder'+side,s3,[sgn*.08,.05,0])
    const ua = make('upperarm'+side,sh,[sgn*.09,0,0])
    const la = make('lowerarm'+side,ua,[sgn*.23,-.16,0])
    make('hand'+side,la,[sgn*.21,-.15,0])
    const ul = make('upperleg'+side,hip,[sgn*.1,-.05,0])
    const ll = make('lowerleg'+side,ul,[0,-.42,0])
    const ft = make('foot'+side,ll,[0,-.42,0])
    make('ball'+side,ft,[0,-.05,.12])
  }
  root.updateMatrixWorld(true)
  const overlay = createAnimOverlay(bones,root) // clips import async
  const poseDown = () => {
    for (const [n,sgn] of [['upperarm_l',1],['upperarm_r',-1]])
      bones.find(b => b.name === n).quaternion
        .setFromAxisAngle(new T.Vector3(0,0,1),sgn*-.95)
  }
  poseDown(); root.updateMatrixWorld(true)
  await new Promise(r => setTimeout(r,300)) // import resolves, setClips runs
  const fm = createFreeMove()
  const sample = {mode:'ground',speed:0,vy:0,yaw:0,localX:0,localZ:0,
    narrow:false,anchored:false,tension:0,catchAge:Infinity,
    releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,impact:0}
  for (let i = 0; i < 180; i++) {
    fm.state.tick = i; hip.position.set(0,.95,0); poseDown()
    fm.update(1/60,sample,{x:0,y:0})
    overlay.apply(i/60,1/60,action({free:fm.state}),false)
    root.updateMatrixWorld(true)
  }
  const pos = n => bones.find(b => b.name === n).getWorldPosition(new T.Vector3())
  for (const side of ['_l','_r']) {
    const dir = pos('lowerarm'+side).sub(pos('upperarm'+side)).normalize()
    assert.ok(dir.y < -.8, `upperarm${side} dir y ${dir.y}`)
    assert.ok(pos('hand'+side).y < 1.1, `hand${side} y ${pos('hand'+side).y}`)
  }
})
test('retargeted clips put limbs where the clip puts them', async () => {
  const clips = await import('../src/player/mixamo-clips.js')
  const {createFreeMove} = await import('../src/player/free-move.js')
  const sample = {mode:'ground',speed:0,vy:0,yaw:0,localX:0,localZ:0,
    narrow:false,anchored:false,tension:0,catchAge:Infinity,
    releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,impact:0}
  // Wave: right hand ends up above the shoulder, forearm raised.
  {
    const {root,bones,hip} = rig()
    const fm = createFreeMove()
    fm.state.emote = 'wave'; fm.state.emoteWeight = 1; fm.state.emoteAge = .4
    const overlay = createAnimOverlay(bones,root,clips)
    for (let i = 0; i < 120; i++) {
      fm.state.tick = i
      hip.position.set(0,.95,0) // the solver redraws the pose each frame
      overlay.apply(i/60,1/60,action({free:fm.state}),false)
      root.updateMatrixWorld(true)
    }
    const hand = new T.Vector3(), head = new T.Vector3()
    let best = -Infinity
    for (let i = 0; i < 90; i++) {
      fm.state.tick = 200+i; hip.position.set(0,.95,0)
      overlay.apply(2+i/60,1/60,action({free:fm.state}),false)
      root.updateMatrixWorld(true)
      bones.find(b => b.name === 'hand_r').getWorldPosition(hand)
      bones.find(b => b.name === 'shoulder_r').getWorldPosition(head)
      best = Math.max(best,hand.y-head.y)
    }
    assert.ok(best > .08, `best hand-shoulder ${best}`)
  }
  // Crouch clip: hips drop well below standing.
  {
    const {root,bones,hip} = rig()
    const fm = createFreeMove()
    const overlay = createAnimOverlay(bones,root,clips)
    for (let i = 0; i < 120; i++) {
      fm.state.tick = i
      hip.position.set(0,.95,0)
      fm.update(1/60,sample,{x:0,y:0,crouch:true})
      overlay.apply(i/60,1/60,action({free:fm.state}),false)
      root.updateMatrixWorld(true)
    }
    assert.ok(hip.position.y < .65, `hip ${hip.position.y}`)
  }
})
test('clip wrists stay in line with the forearm at idle and walk', async () => {
  // Regression: hands are terminal in the baked bone list, so their
  // bind direction fell back to straight down in both clip libraries
  // and the hand was never aligned. The T-pose clip delta then bent
  // this rig's A-pose wrist ~40 degrees past the forearm, fingers
  // clawing into the thigh. A-pose rig with knuckle bones, solver
  // arms-down pose redrawn each frame, as in game.
  const clips = await import('../src/player/mixamo-clips.js')
  const {locomotionBlend} = await import('../src/player/free-move.js')
  const root = new T.Group(), bones = []
  const make = (name,parent,pos=[0,0,0]) => {
    const b = new T.Bone(); b.name = name; b.position.set(...pos)
    parent.add(b); bones.push(b); return b
  }
  const hip = make('hip',root,[0,.95,0])
  const s1 = make('spine_01',hip,[0,.15,0]), s2 = make('spine_02',s1,[0,.15,0])
  const s3 = make('spine_03',s2,[0,.15,0]), neck = make('neck',s3,[0,.12,0])
  make('head',neck,[0,.1,0])
  for (const [side,sgn] of [['_l',1],['_r',-1]]) {
    const sh = make('shoulder'+side,s3,[sgn*.08,.05,0])
    const ua = make('upperarm'+side,sh,[sgn*.09,0,0])
    const la = make('lowerarm'+side,ua,[sgn*.23,-.16,0])
    const ha = make('hand'+side,la,[sgn*.21,-.15,0])
    make('middle_01'+side,ha,[sgn*.075,-.054,0])
    const ul = make('upperleg'+side,hip,[sgn*.1,-.05,0])
    const ll = make('lowerleg'+side,ul,[0,-.42,0])
    const ft = make('foot'+side,ll,[0,-.42,0])
    make('ball'+side,ft,[0,-.05,.12])
  }
  root.updateMatrixWorld(true)
  const pos = n => bones.find(b => b.name === n)
    .getWorldPosition(new T.Vector3())
  for (const speed of [0,2.55]) {
    const overlay = createAnimOverlay(bones,root,clips)
    const fm = createFreeMove()
    let worst = 0
    for (let i = 0; i < 240; i++) {
      fm.state.tick = i; hip.position.set(0,.95,0)
      for (const [n,sgn] of [['upperarm_l',1],['upperarm_r',-1]])
        bones.find(b => b.name === n).quaternion
          .setFromAxisAngle(new T.Vector3(0,0,1),sgn*-.95)
      for (const n of ['lowerarm_l','lowerarm_r','hand_l','hand_r'])
        bones.find(b => b.name === n).quaternion.identity()
      fm.state.loco = locomotionBlend(speed,0,speed,{})
      overlay.apply(i/60,1/60,action({speed,free:fm.state}),false)
      root.updateMatrixWorld(true)
      if (i < 180) continue
      for (const side of ['_l','_r']) {
        const fore = pos('hand'+side).sub(pos('lowerarm'+side)).normalize()
        const hand = pos('middle_01'+side).sub(pos('hand'+side)).normalize()
        const bend = Math.acos(Math.max(-1,Math.min(1,fore.dot(hand))))
        worst = Math.max(worst,bend)
        // Fingers must not point in across the thigh.
        assert.ok(side === '_l' ? hand.x > -.2 : hand.x < .2,
          `speed ${speed} hand${side} dir x ${hand.x}`)
      }
    }
    assert.ok(worst < .44,
      `speed ${speed} worst wrist bend ${(worst*180/Math.PI).toFixed(1)}deg`)
  }
})

test('clip changes crossfade instead of dipping through the solver', () => {
  // Regression: the single clip slot decayed the outgoing clip to
  // <.05 before swapping (~.25 s), so combo clips chained at .21 s
  // arrived a move late / after their hit frame and locomotion->
  // combat boundaries dipped through the bare solver pose. Two
  // constant opposite poses isolate the blend: idle holds the arm
  // at +1.2 rad, walk at -1.2, solver pose is identity (0).
  const {root,bones,hip} = rig()
  const names = bones.map(b => b.name)
  const clipOf = angle => {
    const q = new Int16Array(2*names.length*4)
    for (let f = 0; f < 2; f++)
      names.forEach((n,i) => {
        const o = (f*names.length+i)*4
        if (n === 'upperarm_l') {
          q[o] = Math.round(Math.sin(angle/2)*32767)
          q[o+3] = Math.round(Math.cos(angle/2)*32767)
        } else q[o+3] = 32767
      })
    return {dur:1,fps:2,frames:2,
      data:Buffer.from(q.buffer).toString('base64'),
      hip:Buffer.from(new Int16Array(6).buffer).toString('base64')}
  }
  const overlay = createAnimOverlay(bones,root,{
    MIXAMO_BONES:names,
    MIXAMO_CLIPS:{idle:clipOf(1.2),walk:clipOf(-1.2)}})
  overlay.setSource('mixamo')
  const arm = bones.find(b => b.name === 'upperarm_l')
  const loco = over => ({idle:0,walk:0,jog:0,sprint:0,strafe:0,
    backpedal:0,strafeSide:0,dirAngle:0,...over})
  let tick = 0
  const frame = l => {
    for (const b of bones) b.quaternion.identity()
    hip.position.set(0,.95,0); root.updateMatrixWorld(true)
    overlay.apply(tick/60,1/60,action({free:{tick:tick++,loco:l,
      idleTier:0,crouch:0,crouching:false}}),false)
    root.updateMatrixWorld(true)
    return 2*Math.atan2(arm.quaternion.x,arm.quaternion.w)
  }
  let angle = 0
  for (let i = 0; i < 90; i++) angle = frame(loco({idle:1}))
  assert.ok(angle > 1,`idle settled ${angle}`)
  const angles = []
  for (let i = 0; i < 18; i++) angles.push(frame(loco({walk:1})))
  // Incoming clip is clearly present within 100 ms (the old gate
  // still showed the decaying idle pose, angle ~+.35, at 100 ms).
  assert.ok(angles[5] < -.3,`walk present at 100ms ${angles[5]}`)
  // No solver dead zone: only the frames actually crossing between
  // the two poses pass near identity (old blend: ~6 frames).
  const dead = angles.filter(a => Math.abs(a) < .15).length
  assert.ok(dead <= 3,`solver dead-zone frames ${dead}`)
  // And no pop: bounded per-frame travel throughout.
  let prevAngle = angle
  for (const a of angles) {
    assert.ok(Math.abs(a-prevAngle) < .5,
      `pop ${prevAngle} -> ${a}`)
    prevAngle = a
  }
  assert.ok(angles.at(-1) < -.65,`walk settled ${angles.at(-1)}`)
})

test('swing with Infinity catchAge keeps every bone finite', () => {
  // catchAge stays Infinity until a fast catch; sampling the
  // swing clip at Infinity made all bone quaternions NaN and
  // the body vanished mid-swing (Nathan 2026-12-26).
  const {root,bones} = rig()
  const overlay = createAnimOverlay(bones,root)
  overlay.setFirstPerson(true)
  for (let i = 0; i < 30; i++)
    overlay.apply(i/60,1/60,action({mode:'swing',hand:-1,anchor:{},
      tension:.8,age:i/60,speed:20,velocity:{x:0,y:2,z:20}}),false)
  root.updateMatrixWorld(true)
  for (const b of bones) {
    assert.ok(Number.isFinite(b.quaternion.x+b.quaternion.y+
      b.quaternion.z+b.quaternion.w), b.name+' quaternion finite')
    assert.ok(Number.isFinite(b.position.x+b.position.y+b.position.z),
      b.name+' position finite')
  }
})

test('model never vanishes: stale free on a wall, missing wind, Infinity carriage', () => {
  // Nathan 2026-12-26: "sometimes it just disappears the model".
  // Holes found: stride shaping read free.climbPhase after the
  // free state went stale (race) on a wall -- a throw mid-tick;
  // combat pose without wind NaN'd the hip; an Infinity carriage
  // angle passed turn() and NaN'd bone quaternions.
  const {root,bones} = rig()
  const overlay = createAnimOverlay(bones,root)
  overlay.setFirstPerson(true)
  const fm = createFreeMove()
  fm.state.tick = 1
  // Tick the free state once, then let it go stale (>0.3 s) while
  // the action stays on a wall.
  overlay.apply(0,1/60,action({mode:'wall',speed:3,free:fm.state}),false)
  for (let i = 1; i <= 30; i++)
    overlay.apply(i/60,1/60,action({mode:'wall',speed:3,free:fm.state,
      combat:{name:'finisher',u:.2,side:1,strike:.5,
        carriage:{inward:Infinity,lift:NaN,guard:Infinity,forward:0}}}),false)
  root.updateMatrixWorld(true)
  for (const b of bones) {
    assert.ok(Number.isFinite(b.quaternion.x+b.quaternion.y+
      b.quaternion.z+b.quaternion.w), b.name+' quaternion finite')
    assert.ok(Number.isFinite(b.position.x+b.position.y+b.position.z),
      b.name+' position finite')
  }
})

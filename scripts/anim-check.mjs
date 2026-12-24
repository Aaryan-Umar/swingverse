// Pose check for every baked Mixamo clip through the real overlay on an
// A-pose rig, solver arms-down pose redrawn each frame (the in-game
// path, clips arriving async). Renders front/side stick figures to
// out/anim-check/clips.png and asserts limb directions per clip.
//
//   node scripts/anim-check.mjs
import * as T from 'three'
import sharp from 'sharp'
import {mkdirSync} from 'node:fs'
import {createAnimOverlay} from '../src/player/anim-overlay.js'
import {createFreeMove, locomotionBlend} from '../src/player/free-move.js'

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
const poseDown = bones => {
  for (const [n,sgn] of [['upperarm_l',1],['upperarm_r',-1]])
    bones.find(b => b.name === n).quaternion
      .setFromAxisAngle(new T.Vector3(0,0,1),sgn*-.95)
}
const action = over => ({mode:'ground',hand:1,tension:0,catchAge:Infinity,
  releaseAge:Infinity,flip:null,dive:false,touchdown:Infinity,speed:0,
  velocity:{x:0,y:0,z:0},age:0,impact:0,...over})

// name -> [action overrides, free-state mutation, seconds to settle]
const loco = (speed,x=0,z=speed) => locomotionBlend(speed,x,z,{})
const STATES = [
  ['idle',{},f=>{f.loco=loco(0)}],
  ['walk',{speed:2.55},f=>{f.loco=loco(2.55)}],
  ['run',{speed:7.6},f=>{f.loco=loco(7.6)}],
  ['sprint',{speed:13},f=>{f.loco=loco(13)}],
  ['strafe_l',{speed:3},f=>{f.loco=loco(3,-3,0)}],
  ['strafe_r',{speed:3},f=>{f.loco=loco(3,3,0)}],
  ['turn',{},f=>{f.turn=.9;f.turnSide=1;f.loco=loco(0)}],
  ['wave',{},f=>{f.emote='wave';f.emoteWeight=1;f.emoteAge=.5;f.loco=loco(0)}],
  ['talk',{},f=>{f.idleTier=2;f.loco=loco(0)}],
  ['sit',{},f=>{f.perch=1;f.loco=loco(0)}],
  ['crouch',{},f=>{f.crouch=1;f.crouching=true;f.loco=loco(0)}],
  ['jump',{mode:'jump',age:.25,speed:4,velocity:{x:0,y:4,z:0}},f=>{}],
  ['fall',{mode:'air',speed:12,velocity:{x:0,y:-12,z:0}},f=>{}],
  ['swing',{mode:'swing',anchor:{},catchAge:.45,tension:.8,speed:24,
    velocity:{x:0,y:-4,z:20}},f=>{}],
  ['flip',{mode:'air',flip:'front',speed:18,velocity:{x:0,y:5,z:0}},f=>{}],
  ['land',{mode:'land',age:.18,impact:20},f=>{f.landRecover=.8;f.loco=loco(0)}],
  ['vault',{speed:6},f=>{f.vaulting=true;f.vault=.45;f.loco=loco(6)}],
  ['roll',{speed:5},f=>{f.dodge=.5;f.loco=loco(5)}],
  ['climb',{mode:'wall',speed:2,velocity:{x:0,y:.5,z:0}},f=>{f.climbPhase=1.2}],
  ['climbup',{mode:'wall',speed:3,velocity:{x:0,y:3,z:0}},f=>{f.climbPhase=1.2}],
  ['hang',{mode:'wall',speed:0},f=>{}]
]
// Expected mean upperarm_l direction-y sign per clip (down negative).
const UA_Y = {idle:-.8,walk:-.75,run:-.35,sprint:-.15,wave:-.6,talk:-.6,
  sit:-.6,crouch:-.4,land:-.4,vault:-.4,hang:.55}

const panels = []
let failures = 0
for (const [name,over,mutate] of STATES) {
  const {root,bones,hip} = rig()
  const overlay = createAnimOverlay(bones,root) // async clip import
  poseDown(bones); root.updateMatrixWorld(true)
  await new Promise(r => setTimeout(r,60)) // clips land on posed rig
  const fm = createFreeMove()
  let uaY = 0, samples = 0, bestHandR = -9
  const pos = n => bones.find(b => b.name === n)
    .getWorldPosition(new T.Vector3())
  for (let i = 0; i < 240; i++) {
    fm.state.tick = i; hip.position.set(0,.95,0); poseDown(bones)
    mutate(fm.state)
    overlay.apply(i/60,1/60,action({...over,free:fm.state,
      age:(over.age ?? 0)+Math.max(0,i-180)/60}),false)
    root.updateMatrixWorld(true)
    if (i >= 180) {
      uaY += pos('lowerarm_l').sub(pos('upperarm_l')).normalize().y
      samples++
      bestHandR = Math.max(bestHandR,pos('hand_r').y-pos('shoulder_r').y)
    }
  }
  uaY /= samples
  const joints = {}
  for (const b of bones) joints[b.name] = pos(b.name).toArray()
  panels.push({name,joints})
  const want = UA_Y[name]
  const ok = want === undefined || (want < 0 ? uaY < want : uaY > want)
  if (!ok) failures++
  console.log(name.padEnd(9),'upperarm_l dirY',uaY.toFixed(2),
    'handR-shoulderY best',bestHandR.toFixed(2),ok ? 'ok' : 'FAIL')
  if (name === 'wave' && bestHandR < .05) { failures++; console.log('  wave hand never rises FAIL') }
}

// Stick-figure sheet: front (x,y) and side (z,y) per clip.
const LINES = [['hip','spine_03'],['spine_03','head'],
  ['spine_03','shoulder_l'],['shoulder_l','upperarm_l'],
  ['upperarm_l','lowerarm_l'],['lowerarm_l','hand_l'],
  ['spine_03','shoulder_r'],['shoulder_r','upperarm_r'],
  ['upperarm_r','lowerarm_r'],['lowerarm_r','hand_r'],
  ['hip','upperleg_l'],['upperleg_l','lowerleg_l'],['lowerleg_l','foot_l'],
  ['foot_l','ball_l'],['hip','upperleg_r'],['upperleg_r','lowerleg_r'],
  ['lowerleg_r','foot_r'],['foot_r','ball_r']]
const PW = 150, PH = 210, cols = 7
const rows = Math.ceil(panels.length/cols)
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols*PW*2}" height="${rows*PH}">`
svg += `<rect width="100%" height="100%" fill="#20242c"/>`
panels.forEach(({name,joints},i) => {
  for (const [view,axis] of [['front',0],['side',2]]) {
    const ox = (i%cols)*PW*2+(view === 'side' ? PW : 0)
    const oy = Math.floor(i/cols)*PH
    const px = p => [ox+PW/2+p[axis]*72, oy+PH-28-p[1]*88]
    for (const [a,b] of LINES) {
      const [x1,y1] = px(joints[a]), [x2,y2] = px(joints[b])
      svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e8ecf4" stroke-width="3" stroke-linecap="round"/>`
    }
    const [hx,hy] = px(joints.head)
    svg += `<circle cx="${hx}" cy="${hy-9}" r="9" fill="none" stroke="#e8ecf4" stroke-width="3"/>`
    if (view === 'front')
      svg += `<text x="${ox+8}" y="${oy+18}" fill="#ffb454" font-family="sans-serif" font-size="14">${name}</text>`
  }
})
svg += '</svg>'
mkdirSync(new URL('../out/anim-check/',import.meta.url),{recursive:true})
await sharp(Buffer.from(svg)).png()
  .toFile(new URL('../out/anim-check/clips.png',import.meta.url).pathname)
console.log('wrote out/anim-check/clips.png',panels.length,'clips,',
  failures,'failures')
process.exit(failures ? 1 : 0)

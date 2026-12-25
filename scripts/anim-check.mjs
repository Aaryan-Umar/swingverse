// Pose check for every baked clip library through the real overlay on
// an A-pose rig, solver arms-down pose redrawn each frame (the in-game
// path). Renders front/side stick-figure sheets per Anim lab source:
//   out/anim-check/clips.png      Mixamo (asserted limb directions)
//   out/anim-check/supavoxel.png  Mesh2Motion CC0 clips + combat
//   out/anim-check/stride.png     Mixamo clips + Stride shaping
//   out/anim-check/npc.png        NPC figures from SupaVoxel clips
//
//   node scripts/anim-check.mjs
import * as T from 'three'
import sharp from 'sharp'
import {mkdirSync} from 'node:fs'
import {createAnimOverlay} from '../src/player/anim-overlay.js'
import {createFreeMove, locomotionBlend} from '../src/player/free-move.js'
import {applyNpcClip} from '../src/expansion/npc-figure.js'
import * as supaMod from '../src/player/supavoxel-clips.js'
import * as mixamoMod from '../src/player/mixamo-clips.js'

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
const combatState = name => [name,
  {combat:{name,u:.55,wind:.15,strike:1,recover:0,side:1}},
  f=>{f.loco=loco(0)}]
const SUPA_EXTRA = [
  ...['jab','cross','hook','roundhouse','sweep','launcher','counter',
    'finisher','groundPound','webStrike','webYank','guard'].map(combatState),
  ['slide',{speed:8},f=>{f.slide=1;f.loco=loco(8)}],
  ['wallrun',{mode:'wall',move:'wallrun',speed:9,velocity:{x:0,y:0,z:9}},f=>{}],
  ['crawl',{mode:'wall',speed:1},f=>{f.crawl=true;f.climbPhase=1}]
]
// Expected mean upperarm_l direction-y per clip (down negative).
const UA_Y = {
  mixamo:{idle:-.8,walk:-.75,run:-.35,sprint:-.15,wave:-.6,talk:-.6,
    sit:-.6,crouch:-.4,land:-.4,vault:-.4,hang:.55},
  // SupaVoxel arms hang at idle/walk/talk; hang reaches up. Combat and
  // traversal poses are sheet-checked, not direction-asserted.
  supavoxel:{idle:-.75,walk:-.7,talk:-.55,sit:-.5,hang:.4},
  stride:{idle:-.75,walk:-.65,run:-.25}
}

let failures = 0
async function runSource(source,states) {
  const panels = []
  for (const [name,over,mutate] of states) {
    const {root,bones,hip} = rig()
    const overlay = source === 'supavoxel'
      ? createAnimOverlay(bones,root,supaMod)
      : source === 'stride'
        ? createAnimOverlay(bones,root,mixamoMod)
        : createAnimOverlay(bones,root) // async clip import, in-game path
    if (source !== 'mixamo') overlay.setSource(source)
    poseDown(bones); root.updateMatrixWorld(true)
    await new Promise(r => setTimeout(r,60))
    const fm = createFreeMove()
    let uaY = 0, samples = 0, bestHandR = -9, finite = true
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
    for (const b of bones) {
      joints[b.name] = pos(b.name).toArray()
      if (!joints[b.name].every(Number.isFinite)) finite = false
    }
    panels.push({name,joints})
    const want = UA_Y[source]?.[name]
    const ok = finite && (want === undefined ||
      (want < 0 ? uaY < want : uaY > want))
    if (!ok) failures++
    console.log(source.padEnd(10),name.padEnd(12),
      'upperarm_l dirY',uaY.toFixed(2),
      'handR-shoulderY best',bestHandR.toFixed(2),ok ? 'ok' : 'FAIL')
    if (name === 'wave' && source === 'mixamo' && bestHandR < .05) {
      failures++; console.log('  wave hand never rises FAIL')
    }
  }
  return panels
}

// NPC sheet: fake figure with the real bone names/parents and
// arms-down bind offsets, posed by applyNpcClip.
function npcPanels() {
  const defs = {hips:[null,[0,.93,0]],torso:['hips',[0,.16,0]],
    head:['torso',[0,.5,.03]],
    upperArmL:['torso',[.19,.3,0]],forearmL:['upperArmL',[.04,-.25,0]],
    upperArmR:['torso',[-.19,.3,0]],forearmR:['upperArmR',[-.04,-.25,0]],
    thighL:['hips',[.11,-.01,0]],calfL:['thighL',[0,-.42,0]],
    footL:['calfL',[0,-.43,0]],thighR:['hips',[-.11,-.01,0]],
    calfR:['thighR',[0,-.42,0]],footR:['calfR',[0,-.43,0]]}
  const rename = {hips:'hip',torso:'spine_03',head:'head',
    upperArmL:'upperarm_l',forearmL:'lowerarm_l',
    upperArmR:'upperarm_r',forearmR:'lowerarm_r',
    thighL:'upperleg_l',calfL:'lowerleg_l',footL:'foot_l',
    thighR:'upperleg_r',calfR:'lowerleg_r',footR:'foot_r'}
  const panels = []
  for (const [name,time] of [['npc_idle',1],['walk',.4],
      ['npc_walk_texting',.5],['talk',1.2],['npc_phone',1],
      ['npc_cheer',.7],['npc_clap',.6],['guard',.8],['jab',.55],
      ['npc_sit_talk',1],['death',.95]]) {
    const bones = {}, root = new T.Group()
    for (const [n,[par,p]] of Object.entries(defs)) {
      const b = new T.Bone(); b.name = n; b.position.set(...p)
      ;(par ? bones[par] : root).add(b); bones[n] = b
    }
    const fig = {bones,baseHipsY:.93,spec:{height:1.75,build:1}}
    const dur = supaMod.SUPAVOXEL_CLIPS[name].dur
    applyNpcClip(fig,name,time*dur,.95,supaMod)
    if (name === 'npc_sit_talk') bones.hips.position.y = .07+.38
    root.updateMatrixWorld(true)
    const joints = {}
    for (const [n,b] of Object.entries(bones))
      joints[rename[n]] = b.getWorldPosition(new T.Vector3()).toArray()
    // Sheet lines expect shoulder/hand/ball joints; alias them.
    joints.shoulder_l = joints.upperarm_l; joints.shoulder_r = joints.upperarm_r
    // NPC rigs end at forearm/foot; extrapolate hand/ball along the
    // bone's world direction so the sheet shows full limbs.
    const ext = (bone,from,dir,len) => {
      const q = bones[bone].getWorldQuaternion(new T.Quaternion())
      const d = new T.Vector3(...dir).applyQuaternion(q).multiplyScalar(len)
      return joints[from].map((v,i) => v+d.getComponent(i))
    }
    joints.hand_l = ext('forearmL','lowerarm_l',[.16,-.99,0],.26)
    joints.hand_r = ext('forearmR','lowerarm_r',[-.16,-.99,0],.26)
    joints.ball_l = ext('footL','foot_l',[0,-.2,.98],.14)
    joints.ball_r = ext('footR','foot_r',[0,-.2,.98],.14)
    panels.push({name,joints})
    console.log('npc       ',name.padEnd(12),'hipY',
      joints.hip[1].toFixed(2),'headY',joints.head[1].toFixed(2))
  }
  return panels
}

const LINES = [['hip','spine_03'],['spine_03','head'],
  ['spine_03','shoulder_l'],['shoulder_l','upperarm_l'],
  ['upperarm_l','lowerarm_l'],['lowerarm_l','hand_l'],
  ['spine_03','shoulder_r'],['shoulder_r','upperarm_r'],
  ['upperarm_r','lowerarm_r'],['lowerarm_r','hand_r'],
  ['hip','upperleg_l'],['upperleg_l','lowerleg_l'],['lowerleg_l','foot_l'],
  ['foot_l','ball_l'],['hip','upperleg_r'],['upperleg_r','lowerleg_r'],
  ['lowerleg_r','foot_r'],['foot_r','ball_r']]
async function sheet(panels,file) {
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
    .toFile(new URL('../out/anim-check/'+file,import.meta.url).pathname)
  console.log('wrote out/anim-check/'+file,panels.length,'panels')
}

await sheet(await runSource('mixamo',STATES),'clips.png')
await sheet(await runSource('supavoxel',[...STATES,...SUPA_EXTRA]),
  'supavoxel.png')
await sheet(await runSource('stride',STATES),'stride.png')
await sheet(npcPanels(),'npc.png')
console.log(failures,'failures')
process.exit(failures ? 1 : 0)

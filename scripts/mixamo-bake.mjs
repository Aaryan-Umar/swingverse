// Bake Mixamo FBX animation downloads into compact retargeted clips for
// the game skeleton (src/player/mixamo-clips.js). Usage:
//   node scripts/mixamo-bake.mjs <dir-with-fbx> [more dirs...]
// Files are matched by name suffix (…-Walking.fbx, …-Breathing_Idle.fbx).
// Each clip stores, per mapped bone, the world-space rotation delta from
// the Mixamo bind pose (character space, facing +Z, left +X — the same
// frame the game rig uses), quantized to int16 and base64-packed, plus
// the hip translation delta in millimetres. The runtime overlay composes
// delta * game-bind-world, so no Mixamo skeleton ships. Record every
// download in ASSET-LICENCES.md before shipping a bake.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'

export const BONE_MAP = [
  ['hip','Hips'],['spine_01','Spine'],['spine_02','Spine1'],
  ['spine_03','Spine2'],['neck','Neck'],['head','Head'],
  ['shoulder_l','LeftShoulder'],['upperarm_l','LeftArm'],
  ['lowerarm_l','LeftForeArm'],['hand_l','LeftHand'],
  ['shoulder_r','RightShoulder'],['upperarm_r','RightArm'],
  ['lowerarm_r','RightForeArm'],['hand_r','RightHand'],
  ['upperleg_l','LeftUpLeg'],['lowerleg_l','LeftLeg'],
  ['foot_l','LeftFoot'],['ball_l','LeftToeBase'],
  ['upperleg_r','RightUpLeg'],['lowerleg_r','RightLeg'],
  ['foot_r','RightFoot'],['ball_r','RightToeBase']
]
// filename suffix -> [slot, decimation of the 30 fps source]
const SLOTS = {
  Breathing_Idle:['idle',6], Walking:['walk',2], Running:['run',2], Sprint:['sprint',2], Sprint_Turn:['turn',2],
  Waving:['wave',2], Talking:['talk',4], Sitting_Idle:['sit',4],
  Jump:['jump',2,.3,2.17], Falling_Idle:['fall',2],
  // Parkour/swing slots, filled as downloads land:
  Climbing:['climb',2], Vault:['vault',2], Roll:['roll',2],
  Strafing:['strafe',2], Swinging:['swing',2], Backflip:['flip',2],
  Frontflip:['flip',2], Front_Flip:['flip',2], Back_Flip:['flip',2], Hard_Landing:['land',2,.45,2.1],
  Landing:['land',2], Crouching:['crouch',3], Crouching_Idle:['crouch',3],
  Climbing_Ladder:['climb',2], Climbing_Up_Wall:['climbup',2],
  Vaulting:['vault',2], Vault_Over_Box:['vault',2,.15,1.45],
  Hanging_Idle:['hang',4], Rolling:['roll',2], Stand_To_Roll:['roll',2,.35,1.95], Strafing_Left:['strafe_l',2], Strafing_Right:['strafe_r',2],
  Left_Strafe:['strafe_l',2], Right_Strafe:['strafe_r',2],
  Walking_Backwards:['backpedal',2], Backwards_Walking:['backpedal',2],
  Running_Backwards:['backpedal',2], Idle:['idle',3],
  Parkour_Jump:['vault',2], Freehang_Climb:['climb',2],
  Braced_Hang_To_Crouch:['perch',3], Crouch_To_Stand:['crouch',2],
  Swimming:['swim',2], Treading_Water:['swim',3], Crouch_Walking:['crouchwalk',2],
  Swimming:['swim',2], Swinging:['swing',2], Backflip:['flip',2],
  Frontflip:['flip',2], Front_Flip:['flip',2], Back_Flip:['flip',2], Hard_Landing:['land',2,.45,2.1],
  Landing:['land',2],
  Crawling:['crawl',2], Perching:['perch',3], Swimming:['swim',2]
}

function bakeClip(path,step,trimStart=0,trimEnd=Infinity) {
  const buf = readFileSync(path)
  const obj = new FBXLoader().parse(
    buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'')
  const anim = obj.animations.find(a => a.duration > 0)
  if (!anim) throw Error('no animation in '+path)
  const tracks = new Map(anim.tracks.map(t => [t.name,t]))
  // Bind world orientations from the loaded (T-pose) hierarchy. The
  // first bone of each name is the hierarchy one; duplicates hang under
  // it at identity and are ignored.
  obj.updateMatrixWorld(true)
  const bindWorld = new Map(), bindLocal = new Map(), parentOf = new Map()
  for (const [,mix] of BONE_MAP) {
    const bone = obj.getObjectByName('mixamorig'+mix)
    if (!bone) throw Error('missing bone '+mix+' in '+path)
    bindWorld.set(mix,bone.getWorldQuaternion(new T.Quaternion()))
    bindLocal.set(mix,bone.quaternion.clone())
    let p = bone.parent
    while (p && !BONE_MAP.some(([,m]) => 'mixamorig'+m === p.name)) p = p.parent
    parentOf.set(mix,p ? p.name.replace('mixamorig','') : null)
  }
  const hipsBind = obj.getObjectByName('mixamorigHips').position.clone()
  // Bind segment direction per bone (to its first mapped child), for
  // absolute-pose retargeting onto a rig whose bind pose differs
  // (Mixamo T-pose vs the game's A-pose).
  const bindDirs = {}
  for (const [game,mix] of BONE_MAP) {
    const bone = obj.getObjectByName('mixamorig'+mix)
    const child = BONE_MAP.map(([,m]) => m)
      .find(m => parentOf.get(m) === mix)
    const from = bone.getWorldPosition(new T.Vector3())
    const to = child
      ? obj.getObjectByName('mixamorig'+child).getWorldPosition(new T.Vector3())
      : from.clone().add(new T.Vector3(0,-1,0))
    bindDirs[game] = to.sub(from).normalize().toArray()
      .map(v => +v.toFixed(4))
  }
  const hipTrack = tracks.get('mixamorigHips.position')
  const times = tracks.get('mixamorigHips.quaternion').times
  const frames = []
  for (let i = 0; i < times.length; i += step)
    if (times[i] >= trimStart && times[i] <= trimEnd) frames.push(i)
  if (!frames.length) frames.push(0)
  const quat = new Int16Array(frames.length*BONE_MAP.length*4)
  const hip = new Int16Array(frames.length*3)
  const world = new Map(), local = new T.Quaternion(), delta = new T.Quaternion()
  frames.forEach((fi,frame) => {
    for (const [,mix] of BONE_MAP) {
      const track = tracks.get('mixamorig'+mix+'.quaternion')
      if (track) local.fromArray(track.values,fi*4)
      else local.copy(bindLocal.get(mix))
      const parent = parentOf.get(mix)
      const w = parent ? world.get(parent).clone().multiply(local) : local.clone()
      world.set(mix,w)
      delta.copy(w).multiply(bindWorld.get(mix).clone().invert())
      if (delta.w < 0) { delta.x*=-1; delta.y*=-1; delta.z*=-1; delta.w*=-1 }
      const o = (frame*BONE_MAP.length+BONE_MAP.findIndex(([,m])=>m===mix))*4
      quat[o] = Math.round(delta.x*32767); quat[o+1] = Math.round(delta.y*32767)
      quat[o+2] = Math.round(delta.z*32767); quat[o+3] = Math.round(delta.w*32767)
    }
    // Hip translation delta from bind, cm -> mm. Forward (z) root motion
    // is kept; the runtime decides how much of it to use per slot.
    hip[frame*3] = Math.round((hipTrack.values[fi*3]-hipsBind.x)*10)
    hip[frame*3+1] = Math.round((hipTrack.values[fi*3+1]-hipsBind.y)*10)
    hip[frame*3+2] = Math.round((hipTrack.values[fi*3+2]-hipsBind.z)*10)
  })
  const fps = 30/step
  return {bindDirs,dur:+(frames.length/fps).toFixed(3),fps,frames:frames.length,
    data:Buffer.from(quat.buffer).toString('base64'),
    hip:Buffer.from(hip.buffer).toString('base64'),
    hipY:[Math.min(...hip.filter((_,i)=>i%3===1))/1000,
          Math.max(...hip.filter((_,i)=>i%3===1))/1000]}
}

const dirs = process.argv.slice(2)
if (!dirs.length) { console.error('usage: mixamo-bake.mjs <dir> [...]'); process.exit(1) }
const clips = {}
let bindDirs = {}
for (const dir of dirs) {
  for (const file of readdirSync(dir).filter(f => f.endsWith('.fbx'))) {
    const key = Object.keys(SLOTS).find(k => file.endsWith('-'+k+'.fbx') || file === k+'.fbx')
    if (!key) { console.log('skip (no slot)',file); continue }
    const [slot,step,trimStart,trimEnd] = SLOTS[key]
    const clip = bakeClip(join(dir,file),step,trimStart,trimEnd)
    bindDirs = clip.bindDirs; delete clip.bindDirs
    console.log(slot,file,'dur',clip.dur,'frames',clip.frames,
      'hipY',clip.hipY.map(v=>v.toFixed(2)).join('..'),
      'bytes',Math.round(clip.data.length*.75))
    delete clip.hipY
    clips[slot] = clip
  }
}
// Mirror a left strafe into a right strafe when only one was downloaded:
// reflect delta quaternions across the YZ plane and swap L/R bones.
if (clips.strafe_l && !clips.strafe_r) {
  const src = clips.strafe_l
  const decode16 = b64 => { const b = Buffer.from(b64,'base64')
    return new Int16Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)) }
  const quat = decode16(src.data)
  const hip = decode16(src.hip)
  const names = BONE_MAP.map(([g]) => g)
  const swap = n => n.endsWith('_l') ? n.slice(0,-2)+'_r'
    : n.endsWith('_r') ? n.slice(0,-2)+'_l' : n
  const mirrored = new Int16Array(quat.length)
  for (let f = 0; f < src.frames; f++) {
    for (let b = 0; b < names.length; b++) {
      const from = (f*names.length+names.indexOf(swap(names[b])))*4
      const to = (f*names.length+b)*4
      mirrored[to] = quat[from]; mirrored[to+1] = -quat[from+1]
      mirrored[to+2] = -quat[from+2]; mirrored[to+3] = quat[from+3]
    }
    hip[f*3] = -hip[f*3]
  }
  clips.strafe_r = {...src,
    data:Buffer.from(mirrored.buffer).toString('base64'),
    hip:Buffer.from(hip.buffer).toString('base64')}
  console.log('strafe_r mirrored from strafe_l')
}
const out = `// Baked Mixamo clips (scripts/mixamo-bake.mjs). Source downloads and
// licence record: ASSET-LICENCES.md. Per frame: one world-space delta
// quaternion per bone in MIXAMO_BONES (int16, base64), plus hip delta mm.
export const MIXAMO_BONES = ${JSON.stringify(BONE_MAP.map(([g])=>g))}
export const MIXAMO_BIND_DIRS = ${JSON.stringify(bindDirs)}
export const MIXAMO_CLIPS = ${JSON.stringify(clips,null,1)}
`
writeFileSync(new URL('../src/player/mixamo-clips.js',import.meta.url),out)
console.log('wrote src/player/mixamo-clips.js',out.length,'chars,',
  Object.keys(clips).join(' '))

// Bake Mesh2Motion human animation GLBs (the CC0 library SupaVoxel
// surfaces at supavoxel.com/animation-library) into compact retargeted
// clips for the game skeleton (src/player/supavoxel-clips.js), in the
// exact format scripts/mixamo-bake.mjs produces: per frame, one
// world-space delta quaternion per bone from the source bind pose
// (character space, facing +Z, left +X — Mesh2Motion's rig already
// uses that frame), int16-quantized and base64-packed, plus the hip
// translation delta in millimetres. The runtime overlay composes
// delta * align * game-bind-world, so no source skeleton ships.
//
// The GLBs are untrusted downloads: parse them sandboxed, e.g.
//   run-sandboxed --input scripts/supavoxel-bake.mjs \
//     --input node_modules/meshoptimizer \
//     --input <mesh2motion>/static/assets/human/animations \
//     --output src/player/supavoxel-clips.js \
//     -- node scripts/supavoxel-bake.mjs \
//        <mesh2motion>/static/assets/human/animations \
//        src/player/supavoxel-clips.js
// (paths relative to the repo root). Licence record: ASSET-LICENCES.md.
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {MeshoptDecoder} from 'meshoptimizer'

// Game bone -> Mesh2Motion bone, same order as MIXAMO_BONES so the
// overlay's clip path is shared between the two libraries.
export const BONE_MAP = [
  ['hip','pelvis'],['spine_01','spine_01'],['spine_02','spine_02'],
  ['spine_03','spine_03'],['neck','neck_01'],['head','head'],
  ['shoulder_l','clavicle_l'],['upperarm_l','upperarm_l'],
  ['lowerarm_l','lowerarm_l'],['hand_l','hand_l'],
  ['shoulder_r','clavicle_r'],['upperarm_r','upperarm_r'],
  ['lowerarm_r','lowerarm_r'],['hand_r','hand_r'],
  ['upperleg_l','thigh_l'],['lowerleg_l','calf_l'],
  ['foot_l','foot_l'],['ball_l','ball_l'],
  ['upperleg_r','thigh_r'],['lowerleg_r','calf_r'],
  ['foot_r','foot_r'],['ball_r','ball_r']
]

// slot -> [source file stem, bake fps, trimStart, trimEnd, hipXZ scale]
// Locomotion slots reuse the Mixamo slot names so desiredClip() in
// anim-overlay.js drives either library unchanged. Combat slots are
// named after expansion/combat.js attacks. npc_* slots feed the
// Dev-mode NPC clip pose in expansion/npc-figure.js.
export const SLOTS = {
  // Player locomotion / traversal
  idle:['idle-a',8], walk:['walk',12], run:['jog',12],
  sprint:['sprint',12], strafe_l:['strafe-left',12],
  strafe_r:['strafe-right',12], backpedal:['walk-backwards',12],
  turn:['turn-left-90',10,0,1.2], crouch:['crouch-idle',8],
  crouchwalk:['crouch-walk',10], jump:['jump-running',15],
  fall:['freefall',12], land:['jump-land',15,0,1.05],
  roll:['roll',15,0,1.5,.3], climb:['climb-wall',12],
  climbup:['ledge-climb-up',12,.4,2.6,.3], hang:['ledge-hang',8],
  vault:['climbup-1m-rm',15,0,Infinity,.3], swim:['swim-fwd',12],
  sit:['sitting-idle',8], talk:['idle-talking',8],
  wave:['cheer-one-arms',12,.3,1.9], flip:['backflip',15,.55,1.95,.2],
  slide:['slide',12], wallrun:['wall-run',15], crawl:['crawl',10],
  swing:['rope-swing',12],
  // Player combat (expansion/combat.js attack names)
  jab:['punch-jab',18], cross:['punch-cross',18],
  hook:['melee-hook',18], roundhouse:['kick-roundhouse',15],
  sweep:['kick-side',15], launcher:['kick-front',15],
  counter:['kick-spin',15,.2,1.6], finisher:['two-handed-overhead-slam',15,.3,1.6],
  groundPound:['attack-ground-pound',15,.9,2.4],
  airKick:['jump-attack',15,.4,1.8], airJab:['fighting-left-jab',18],
  airCross:['fighting-right-jab',18],
  webStrike:['grenade-throw',15,.5,1.6], webYank:['rope-pull',15,0,1],
  dodge:['dodge-back',15], guard:['fighting-idle',12],
  hit:['hit-chest',18], knockback:['hit-knockback',15],
  death:['death-a',8,0,4.4], shoot:['pistol-shoot',15],
  // NPC variants (Dev compare; poseFigure modes map onto these)
  npc_idle:['idle-subtle',8], npc_idle_fold:['idle-foldarms',8],
  npc_listen:['idle-listening',8], npc_phone:['idle-talkingphone',8],
  npc_walk_relaxed:['walk-relaxed',12], npc_walk_female:['walk-female',12],
  npc_walk_formal:['walk-formal',12], npc_walk_happy:['walk-happy',12],
  npc_walk_texting:['texting-walk',12], npc_walk_carry:['walk-carry',12],
  npc_walk_cautious:['walk-cautious',12], npc_cheer:['cheer-two-arms',12],
  npc_clap:['clapping',10], npc_sit_talk:['sitting-talking',8],
  npc_hurt:['idle-hurt',10], npc_angry:['angry',10],
  npc_confused:['confused',8], npc_greet:['cheer-one-arms',12,.3,1.9]
}

// --- quaternion helpers ([x,y,z,w]) ---
const qmul = (a,b) => [
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
  a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
  a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]]
const qinv = q => [-q[0],-q[1],-q[2],q[3]]
const qrot = (q,v) => qmul(qmul(q,[v[0],v[1],v[2],0]),qinv(q)).slice(0,3)
const qnorm = q => { const l = Math.hypot(...q) || 1; return q.map(v => v/l) }
function qslerp(a,b,u) {
  let d = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]
  const s = d < 0 ? -1 : 1; d = Math.abs(d)
  if (d > .9995) return qnorm(a.map((v,i) => v+(s*b[i]-v)*u))
  const th = Math.acos(Math.min(1,d)), st = Math.sin(th)
  const wa = Math.sin((1-u)*th)/st, wb = Math.sin(u*th)/st
  return a.map((v,i) => wa*v+wb*s*b[i])
}

// --- GLB parsing (meshopt-compressed bufferViews decoded) ---
const COMP = {5120:[Int8Array,1],5121:[Uint8Array,1],5122:[Int16Array,2],
  5123:[Uint16Array,2],5125:[Uint32Array,4],5126:[Float32Array,4]}
const NCOMP = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}

async function loadGlb(path) {
  const buf = readFileSync(path)
  if (buf.readUInt32LE(0) !== 0x46546C67) throw Error('not a GLB: '+path)
  const jsonLen = buf.readUInt32LE(12)
  const gltf = JSON.parse(buf.subarray(20,20+jsonLen).toString())
  let off = 20+jsonLen, bin = null
  while (off+8 <= buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off+4)
    if (type === 0x004E4942) bin = buf.subarray(off+8,off+8+len)
    off += 8+len
  }
  await MeshoptDecoder.ready
  const views = gltf.bufferViews.map(bv => {
    const ext = bv.extensions?.EXT_meshopt_compression
    if (!ext) return bin.subarray(bv.byteOffset||0,(bv.byteOffset||0)+bv.byteLength)
    const target = new Uint8Array(ext.count*ext.byteStride)
    MeshoptDecoder.decodeGltfBuffer(target,ext.count,ext.byteStride,
      bin.subarray(ext.byteOffset,ext.byteOffset+ext.byteLength),
      ext.mode,ext.filter)
    return target
  })
  const accessor = i => {
    const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView]
    const [Type,size] = COMP[a.componentType], n = NCOMP[a.type]
    const stride = bv.byteStride || n*size, base = a.byteOffset || 0
    const bytes = views[a.bufferView], out = []
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const read = {1:o=>view.getInt8(o),2:o=>view.getInt16(o,true),
      4:o=>view.getFloat32(o,true)}[size]
    const readU = {1:o=>view.getUint8(o),2:o=>view.getUint16(o,true),
      4:o=>view.getUint32(o,true)}[size]
    const signed = [5120,5122].includes(a.componentType)
    const max = {5120:127,5121:255,5122:32767,5123:65535}[a.componentType]
    for (let k = 0; k < a.count; k++) {
      const row = []
      for (let c = 0; c < n; c++) {
        let v = (signed ? read : a.componentType === 5126 ? read : readU)
          (base+k*stride+c*size)
        if (a.normalized) v = signed ? Math.max(v/max,-1) : v/max
        row.push(v)
      }
      out.push(n === 1 ? row[0] : row)
    }
    return out
  }
  return {gltf,accessor}
}

async function bakeClip(path,fps,trimStart=0,trimEnd=Infinity,hipXZ=1) {
  const {gltf,accessor} = await loadGlb(path)
  const anim = gltf.animations?.find(a => a.channels.length)
  if (!anim) throw Error('no animation in '+path)
  const nodes = gltf.nodes, parent = new Map()
  nodes.forEach((n,i) => (n.children||[]).forEach(c => parent.set(c,i)))
  const byName = new Map(nodes.map((n,i) => [n.name,i]))
  for (const [,src] of BONE_MAP)
    if (!byName.has(src)) throw Error('missing bone '+src+' in '+path)
  // Animated local rotation/translation tracks per node index.
  const tracks = new Map()
  for (const ch of anim.channels) {
    const s = anim.samplers[ch.sampler]
    if (!tracks.has(ch.target.node)) tracks.set(ch.target.node,{})
    tracks.get(ch.target.node)[ch.target.path] =
      {times:accessor(s.input),values:accessor(s.output)}
  }
  const sample = (track,t,fallback,slerp) => {
    if (!track) return fallback
    const {times,values} = track
    if (t <= times[0]) return values[0]
    if (t >= times.at(-1)) return values.at(-1)
    let lo = 0, hi = times.length-1
    while (hi-lo > 1) { const mid = (lo+hi)>>1; times[mid] <= t ? lo = mid : hi = mid }
    const u = (t-times[lo])/(times[hi]-times[lo] || 1)
    return slerp ? qslerp(values[lo],values[hi],u)
      : values[lo].map((v,i) => v+(values[hi][i]-v)*u)
  }
  // World transform of every node at time t (null = bind pose).
  const worldAt = t => {
    const q = new Array(nodes.length), p = new Array(nodes.length)
    const solve = i => {
      if (q[i]) return
      const n = nodes[i], tr = tracks.get(i)
      const lq = t === null ? (n.rotation||[0,0,0,1])
        : qnorm(sample(tr?.rotation,t,n.rotation||[0,0,0,1],true))
      const lt = t === null ? (n.translation||[0,0,0])
        : sample(tr?.translation,t,n.translation||[0,0,0],false)
      const par = parent.get(i)
      if (par === undefined) { q[i] = lq; p[i] = lt }
      else {
        solve(par)
        q[i] = qmul(q[par],lq)
        const rp = qrot(q[par],lt)
        p[i] = [p[par][0]+rp[0],p[par][1]+rp[1],p[par][2]+rp[2]]
      }
    }
    nodes.forEach((_,i) => solve(i))
    return {q,p}
  }
  const bind = worldAt(null)
  // Bind segment direction per bone (to its first mapped child in
  // BONE_MAP order), matching the mixamo bake's alignment contract.
  const mappedParent = new Map()
  for (const [game,src] of BONE_MAP) {
    let par = parent.get(byName.get(src))
    while (par !== undefined &&
        !BONE_MAP.some(([,m]) => m === nodes[par].name))
      par = parent.get(par)
    mappedParent.set(game,par === undefined ? null : nodes[par].name)
  }
  const bindDirs = {}
  for (const [game,src] of BONE_MAP) {
    const child = BONE_MAP.find(([g]) => mappedParent.get(g) === src)
    const from = bind.p[byName.get(src)]
    const to = child ? bind.p[byName.get(child[1])]
      : [from[0],from[1]-1,from[2]]
    const d = to.map((v,i) => v-from[i]), l = Math.hypot(...d) || 1
    bindDirs[game] = d.map(v => +(v/l).toFixed(4))
  }
  const srcDur = Math.max(...anim.samplers.map(s =>
    gltf.accessors[s.input].max[0]))
  const end = Math.min(trimEnd,srcDur)
  const frames = Math.max(2,Math.round((end-trimStart)*fps))
  const quat = new Int16Array(frames*BONE_MAP.length*4)
  const hip = new Int16Array(frames*3)
  const hipBind = bind.p[byName.get('pelvis')]
  for (let f = 0; f < frames; f++) {
    const t = trimStart+f/fps, world = worldAt(Math.min(t,srcDur))
    BONE_MAP.forEach(([game,src],bi) => {
      const i = byName.get(src)
      let delta = qnorm(qmul(world.q[i],qinv(bind.q[i])))
      if (delta[3] < 0) delta = delta.map(v => -v)
      const o = (f*BONE_MAP.length+bi)*4
      delta.forEach((v,c) => quat[o+c] = Math.round(v*32767))
    })
    const hp = world.p[byName.get('pelvis')]
    hip[f*3] = Math.round((hp[0]-hipBind[0])*1000*hipXZ)
    hip[f*3+1] = Math.round((hp[1]-hipBind[1])*1000)
    hip[f*3+2] = Math.round((hp[2]-hipBind[2])*1000*hipXZ)
  }
  return {bindDirs,dur:+(frames/fps).toFixed(3),fps,frames,
    data:Buffer.from(quat.buffer).toString('base64'),
    hip:Buffer.from(hip.buffer).toString('base64'),
    hipY:[Math.min(...hip.filter((_,i)=>i%3===1))/1000,
          Math.max(...hip.filter((_,i)=>i%3===1))/1000]}
}

const [dir,outPath] = process.argv.slice(2)
if (!dir || !outPath) {
  console.error('usage: supavoxel-bake.mjs <animations-dir> <out-file>')
  process.exit(1)
}
const clips = {}
let bindDirs = {}
for (const [slot,[stem,fps,trimStart,trimEnd,hipXZ]] of Object.entries(SLOTS)) {
  const clip = await bakeClip(join(dir,stem+'.glb'),fps,trimStart,trimEnd,hipXZ)
  bindDirs = clip.bindDirs; delete clip.bindDirs
  console.log(slot.padEnd(18),stem.padEnd(28),'dur',clip.dur,
    'frames',clip.frames,'hipY',clip.hipY.map(v=>v.toFixed(2)).join('..'),
    'bytes',Math.round(clip.data.length*.75))
  delete clip.hipY
  clips[slot] = clip
}
const out = `// Baked Mesh2Motion CC0 clips (scripts/supavoxel-bake.mjs), the
// library SupaVoxel surfaces; source and licence record:
// ASSET-LICENCES.md. Per frame: one world-space delta quaternion per
// bone in SUPAVOXEL_BONES (int16, base64), plus hip delta mm. Same
// format as mixamo-clips.js; lazy-loaded for the default 'hybrid'
// player mix and the Dev Anim lab (NPCs only under Dev+SupaVoxel).
export const SUPAVOXEL_BONES = ${JSON.stringify(BONE_MAP.map(([g])=>g))}
export const SUPAVOXEL_BIND_DIRS = ${JSON.stringify(bindDirs)}
export const SUPAVOXEL_CLIPS = ${JSON.stringify(clips,null,1)}
`
writeFileSync(outPath,out)
console.log('wrote',outPath,out.length,'chars,',Object.keys(clips).length,'clips')

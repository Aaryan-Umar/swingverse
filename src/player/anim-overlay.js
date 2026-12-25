import * as T from 'three'
import { swingPose } from './free-move.js'
import { STRIDE_PRESETS, stridePose } from './stride-settings.js'

// Procedural pose overlay for the free-movement layer, applied additively
// on top of the movement/acrobat solvers so every suit shell sharing the
// skeleton (and first-person hands, which are these same bones) inherits
// it. Deltas are small rotations in character space: +X leans the torso
// forward / bends a knee, -X raises a limb forward, +Z abducts the left
// limb, +Y yaws left. When Mixamo clips land they replace these poses
// slot by slot (see CLIP_SLOTS in free-move.js); the weights stay.
const X = new T.Vector3(1,0,0), Y = new T.Vector3(0,1,0), Z = new T.Vector3(0,0,1)
const sat = v => v < 0 ? 0 : v > 1 ? 1 : v

const decode = b64 => {
  const bin = atob(b64), bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Int16Array(bytes.buffer)
}

export function createAnimOverlay(bones,root,clipsOverride=null) {
  const byName = new Map(bones.map(b => [b.name,b]))
  const delta = new T.Quaternion(), parentQ = new T.Quaternion()
  const invParent = new T.Quaternion(), rootQ = new T.Quaternion()
  const axis = new T.Vector3()
  const swing = swingPose({mode:'ground'})
  let applied = false, lastFreeTick = -1, freeStale = 0, flipAge = Infinity
  let stridePhase = 0, strideAmp = 0
  // Rotate one bone by `angle` about a character-space axis, composed in
  // world space against the pose the solvers just drew (parent world
  // matrices are from that pose; deltas are small enough that stale
  // parents are indistinguishable, and no per-frame allocation occurs).
  function turn(name,ax,angle) {
    if (!angle || Math.abs(angle) < .0008) return
    const bone = byName.get(name)
    if (!bone?.parent) return
    axis.copy(ax).applyQuaternion(rootQ)
    delta.setFromAxisAngle(axis,angle)
    bone.parent.getWorldQuaternion(parentQ)
    invParent.copy(parentQ).invert()
    bone.quaternion.premultiply(parentQ).premultiply(delta)
      .premultiply(invParent)
    applied = true
  }
  const both = (base,ax,angleL,angleR=angleL) => {
    turn(base+'_l',ax,angleL); turn(base+'_r',ax,angleR)
  }

  // --- Mixamo clips (lazy chunk; procedural poses cover until loaded,
  // and remain the fallback for slots with no clip yet) ---
  let clipBones = null, clipData = null, animSource = 'mixamo'
  const bindWorld = new Map(), bindPos = new Map()
  root.updateMatrixWorld(true)
  for (const b of bones) {
    bindWorld.set(b.name,b.getWorldQuaternion(new T.Quaternion()))
    bindPos.set(b.name,b.getWorldPosition(new T.Vector3()))
  }
  function setClips(mod) {
    // Both libraries bake to the same format (mixamo-bake.mjs /
    // supavoxel-bake.mjs); only the export prefix differs.
    const prefix = mod.MIXAMO_CLIPS ? 'MIXAMO' : 'SUPAVOXEL'
    clipData = {}
    for (const [name,c] of Object.entries(mod[prefix+'_CLIPS']))
      clipData[name] = {...c,quat:decode(c.data),hip:decode(c.hip)}
    const index = new Map(mod[prefix+'_BONES'].map((n,i) => [n,i]))
    clipBones = []
    const entryByName = new Map()
    for (const bone of bones) {
      if (!index.has(bone.name)) continue
      const entry = {bone,idx:index.get(bone.name),bind:bindWorld.get(bone.name),
        leg:/leg|foot|ball/.test(bone.name),parent:null,
        align:new T.Quaternion(),blended:new T.Quaternion()}
      clipBones.push(entry); entryByName.set(bone.name,entry)
    }
    for (const entry of clipBones) {
      let p = entry.bone.parent
      while (p && !entryByName.has(p.name)) p = p.parent
      entry.parent = p ? entryByName.get(p.name) : null
    }
    // Absolute-pose alignment: rotate this rig's bind segment direction
    // onto Mixamo's, so a raised arm in the clip raises this rig's arm
    // to the same place despite the different bind poses. Bind positions
    // are the ones captured at creation: clips load async, by which
    // time the solvers have posed the figure (arms down at idle), and
    // aligning from that pose raised every clip's arms sideways.
    const from = new T.Vector3(), to = new T.Vector3(), dir = new T.Vector3()
    for (const entry of clipBones) {
      // Segment child in baked-bone order (hip->spine_01, spine_03->neck),
      // matching the bake; bone order would pick a leg/shoulder instead.
      const child = clipBones.filter(e => e.parent === entry)
        .sort((a,b) => a.idx-b.idx)[0]
      from.copy(bindPos.get(entry.bone.name))
      if (child) to.copy(bindPos.get(child.bone.name))
      else to.copy(from).add(dir.set(0,-1,0))
      dir.copy(to).sub(from)
      let mixDir = mod[prefix+'_BIND_DIRS']?.[entry.bone.name]
      // Hands are terminal in the baked bone list, so both bakes fell
      // back to a straight-down bind direction for them. That left the
      // hand unaligned: the clip delta (T-pose arm along +/-X rotated
      // down to idle) was applied to this rig's A-pose hand, already
      // angled down-out, bending the wrist ~40 degrees past the
      // forearm and into the thigh at idle. Align the real hand
      // segment (wrist to middle knuckle; the forearm line stands in
      // on rigs without finger bones) onto the source forearm line,
      // which the hand continues in the source bind pose.
      if (/^hand_[lr]$/.test(entry.bone.name)) {
        const side = entry.bone.name.slice(-1)
        const knuckle = bindPos.get('middle_01_'+side)
        if (knuckle) dir.copy(knuckle).sub(from)
        else if (entry.parent)
          dir.copy(from).sub(bindPos.get(entry.parent.bone.name))
        mixDir = mod[prefix+'_BIND_DIRS']?.['lowerarm_'+side] ?? mixDir
      }
      entry.align.identity()
      if (dir.lengthSq() > 1e-8 && mixDir)
        entry.align.setFromUnitVectors(dir.normalize(),
          new T.Vector3(...mixDir).normalize())
    }
  }
  let mixamoMod = clipsOverride || null, supaMod = null
  if (clipsOverride) setClips(clipsOverride)
  else import('./mixamo-clips.js').then(mod=>{ mixamoMod=mod; if(animSource!=='supavoxel') setClips(mod) }).catch(() => {})
  // Dev anim lab (Dev Mode only, main.js): 'mixamo' current clips;
  // 'supavoxel' the Mesh2Motion CC0 clips baked by
  // scripts/supavoxel-bake.mjs (locomotion, combat and NPC variants),
  // lazy-loaded on first selection; 'stride' Mixamo clips plus
  // Stride-style shaping from stride-settings.js below.
  function setSource(source) {
    animSource = source
    clip.name = null; clip.weight = 0
    if (source === 'supavoxel') {
      if (supaMod) setClips(supaMod)
      else {
        clipData = null // procedural poses cover until the chunk lands
        import('./supavoxel-clips.js').then(mod => {
          supaMod = mod
          if (animSource === 'supavoxel') setClips(mod)
        }).catch(() => {})
      }
    } else if (mixamoMod) setClips(mixamoMod)
  }
  const clip = {name:null,time:0,weight:0,rate:1,leg:1,hipY:1}
  const want = {name:null,weight:0,rate:1,leg:1,hipY:1}
  const qA = new T.Quaternion(), qB = new T.Quaternion()
  const qDesired = new T.Quaternion(), qSolver = new T.Quaternion()
  function sampleClip(c,time,idx,out) {
    const pos = ((time % c.dur)+c.dur) % c.dur*c.fps
    const f0 = Math.floor(pos) % c.frames, f1 = (f0+1) % c.frames
    const u = pos-Math.floor(pos)
    // Stride is the baked bone count, which may exceed clipBones if the
    // rig lacks a bone; recover it from the data length.
    const stride = c.quat.length/(c.frames*4)
    const o0 = (f0*stride+idx)*4, o1 = (f1*stride+idx)*4
    qA.set(c.quat[o0]/32767,c.quat[o0+1]/32767,c.quat[o0+2]/32767,c.quat[o0+3]/32767)
    qB.set(c.quat[o1]/32767,c.quat[o1+1]/32767,c.quat[o1+2]/32767,c.quat[o1+3]/32767)
    out.copy(qA).slerp(qB,u)
    return pos
  }
  function desiredClip(action,free) {
    want.name = null; want.weight = 0; want.rate = 1; want.leg = 1; want.hipY = 1
    if (!clipData) return want
    const speed = action.speed || 0, loco = free?.loco
    const set = (name,weight,rate=1,leg=1,hipY=1) => {
      if (clipData[name]) Object.assign(want,{name,weight,rate,leg,hipY})
    }
    // SupaVoxel combat clips are named after the attacks; the clip
    // clock is the attack's own progress (applyClip), and the
    // procedural combat pose below fades out under it.
    if (animSource === 'supavoxel' && action.combat?.name &&
        clipData[action.combat.name])
      set(action.combat.name,.92,1,.85,.8)
    else if (free?.slide > .35 && clipData.slide)
      set('slide',free.slide*.9,1,.9,.85)
    else if (action.move === 'wallrun' && clipData.wallrun)
      set('wallrun',.85,Math.max(.7,Math.min(1.6,speed/9)),.8,.3)
    else if (action.mode === 'wall' && free?.crawl && clipData.crawl)
      set('crawl',.85,.8+speed*.2,.9,.4)
    else if (action.mode === 'swing' && action.anchor && clipData.swing)
      set('swing',.42,1,.6,0)
    else if (action.mode === 'land' && clipData.land &&
        (free?.landRecover > .25 || (action.impact || 0) > 14))
      set('land',.85,1,.9,.7)
    else if (free?.vaulting) set('vault',.92,1,.95,.7)
    else if (free?.dodge > .05) set('roll',.65,1,.45,.5)
    else if (free?.turn > .4 && clipData.turn) set('turn',free.turn*.75,1.4,.6,.5)
    else if (free?.emote === 'wave') set('wave',free.emoteWeight,1,.35,.5)
    else if (free?.perch > .45 && speed < .4) set('sit',free.perch,1,.95,1)
    else if (free?.crouch > .4 && speed < 1.1) set('crouch',free.crouch,1,.95,1)
    else if (free?.crouch > .4 && clipData.crouchwalk)
      set('crouchwalk',free.crouch,Math.max(.6,Math.min(1.5,speed/2)),.7,.8)
    else if (action.mode === 'swim' && clipData.swim) set('swim',.8,1,.8,.3)
    else if (action.mode === 'wall' && !free?.crawl)
      set(speed < .5 && clipData.hang ? 'hang'
        : (action.velocity?.y || 0) > 1.5 && clipData.climbup ? 'climbup' : 'climb',
        .85,.8+speed*.25,.9,0)
    else if (action.mode === 'jump') set('jump',.85,1,.9,.25)
    else if (flipAge < .75 && clipData.flip &&
        (action.mode === 'air' || action.mode === 'jump')) set('flip',.62,1,.8,0)
    else if ((action.mode === 'air') && !action.anchor && !action.dive &&
        (action.velocity?.y || 0) < -3) set('fall',.8,1,.9,.3)
    else if (loco && (action.mode === 'ground' || action.mode === 'land')) {
      if (loco.strafe > .45 && clipData[loco.strafeSide > 0 ? 'strafe_r' : 'strafe_l'])
        set(loco.strafeSide > 0 ? 'strafe_r' : 'strafe_l',
          loco.strafe*.8,Math.max(.6,Math.min(1.8,speed/3)),.6,.55)
      else if (loco.backpedal > .55 && clipData.backpedal)
        set('backpedal',loco.backpedal*.8,Math.max(.6,Math.min(1.6,speed/2.5)),.6,.55)
      else if (loco.walk > .25 && loco.walk >= loco.jog)
        set('walk',loco.walk*.82,Math.max(.6,Math.min(1.6,speed/2.55)),.55,.55)
      else if (loco.sprint > .45 && clipData.sprint)
        set('sprint',loco.sprint*.8,Math.max(.8,Math.min(1.5,speed/13)),.55,.55)
      else if (Math.max(loco.jog,loco.sprint) > .25)
        set('run',Math.max(loco.jog,loco.sprint)*.78,
          Math.max(.7,Math.min(2.2,speed/7.6)),.55,.55)
      else if (loco.idle > .5 && !free.crouching)
        if (free.idleTier >= 2) set('talk',.8,1,.35,.5)
        else set('idle',loco.idle*.9,1,.35,.5)
    }
    return want
  }
  function applyClip(dt,action,free) {
    if (!clipData || !clipBones) return
    const w = desiredClip(action,free)
    if (w.name !== clip.name) {
      clip.weight += (0-clip.weight)*(1-Math.exp(-11*dt))
      if (clip.weight < .05) {
        clip.name = w.name; clip.time = 0; clip.weight = Math.max(clip.weight,0)
      }
    } else {
      clip.weight += (w.weight-clip.weight)*(1-Math.exp(-7*dt))
      clip.rate = w.rate; clip.leg = w.leg; clip.hipY = w.hipY
    }
    if (!clip.name || clip.weight < .01) return
    const c = clipData[clip.name]
    if (!c) return
    if (animSource === 'supavoxel' && action.combat?.name === clip.name)
      clip.time = (action.combat.u || 0)*c.dur
    else if (clip.name === 'swing') clip.time = action.catchAge || 0
    else if (clip.name === 'flip') clip.time = flipAge*1.6
    else if (clip.name === 'land') clip.time = (action.age || 0)*1.1
    else if (clip.name === 'jump') clip.time = .35+(action.age || 0)*.95
    else if (clip.name === 'vault' && free?.vaulting) clip.time = .1+free.vault*1.1
    else if (clip.name === 'roll' && free?.dodge > 0) clip.time = (1-free.dodge)*c.dur
    else clip.time += dt*clip.rate
    const hipBone = byName.get('hip')
    // Snapshot solver worlds before overwriting any local, or a child's
    // "solver pose" already contains its parent's clip pose.
    for (const entry of clipBones)
      entry.bone.getWorldQuaternion(entry.solver ??= new T.Quaternion())
    for (const entry of clipBones) {
      const pos = sampleClip(c,clip.time,entry.idx,qDesired)
      qDesired.premultiply(rootQ).multiply(entry.align).multiply(entry.bind)
      const weight = clip.weight*(entry.leg ? clip.leg : 1)
      entry.blended.copy(entry.solver).slerp(qDesired,weight)
      if (entry.parent) {
        invParent.copy(entry.parent.blended).invert()
        entry.bone.quaternion.copy(invParent).multiply(entry.blended)
      } else {
        entry.bone.parent.getWorldQuaternion(parentQ)
        invParent.copy(parentQ).invert()
        entry.bone.quaternion.copy(invParent).multiply(entry.blended)
      }
      if (entry.bone === hipBone) {
        const f0 = Math.floor(pos) % c.frames
        hipBone.position.x += c.hip[f0*3]/1000*clip.weight*.6
        hipBone.position.y += c.hip[f0*3+1]/1000*clip.weight*clip.hipY
        hipBone.position.z += c.hip[f0*3+2]/1000*clip.weight*.4
      }
    }
    applied = true
  }
  function apply(t,dt,action,reset) {
    applied = false
    if (!action || reset) return false
    // The free-movement state is only refreshed in free roam; if it
    // stops ticking (a race started), drop it rather than freezing a
    // crouch/emote pose into the race. Swing poses below are derived
    // from the action itself and always apply.
    if (action.free?.tick !== lastFreeTick) {
      lastFreeTick = action.free?.tick; freeStale = 0
    } else freeStale += dt
    const free = freeStale > .3 ? null : action.free
    root.getWorldQuaternion(rootQ)
    swingPose({mode:action.mode,anchored:!!action.anchor,
      tension:action.tension,catchAge:action.catchAge,
      releaseAge:action.releaseAge,flip:action.flip,dive:action.dive,
      vy:action.velocity?.y||0,touchdown:action.touchdown,
      speed:action.speed||0},swing)
    applyClip(dt,action,free)
    // Procedural poses that duplicate a playing clip fade out, or the
    // two stack into a contortion (vault/climb/flip especially).
    const clipOn = (...names) => names.includes(clip.name) ? clip.weight : 0
    const crouch = free?.crouch || 0
    const perch = free?.perch || 0
    const hip = byName.get('hip')
    // Crouch / perch: hips drop and shift back, knees and ankles fold,
    // torso pitches over the toes, arms hang ready. Perch is the deeper
    // Spider-Man crouch: one hand planted between the feet.
    const crouchWalk = free?.loco ? Math.min(1,free.loco.walk+free.loco.jog) : 0
    const clipFold = (clip.name === 'crouch' || clip.name === 'sit')
      ? clip.weight : 0
    const fold = Math.max(crouch*(1-.38*crouchWalk),perch*.92)*(1-.72*clipFold)
    if (fold > .01 && hip) {
      hip.position.y -= .36*fold
      hip.position.z -= .13*fold
      turn('hip',X,.34*fold)
      turn('spine_02',X,.3*fold)
      turn('spine_03',X,.22*fold)
      turn('neck',X,-.34*fold)
      both('upperleg',X,-.95*fold,-.8*fold)
      both('lowerleg',X,1.55*fold,1.35*fold)
      both('foot',X,-.62*fold,-.55*fold)
      both('upperarm',X,-.32*fold)
      both('lowerarm',X,-.38*fold)
      if (perch > .05) {
        turn('upperarm_r',X,-.85*perch)
        turn('lowerarm_r',X,.5*perch)
        turn('upperleg_l',Z,.34*perch)
        turn('upperleg_r',Z,-.3*perch)
        turn('head',X,.16*perch)
      }
    }
    // Slide: hips low and back, lead leg straight, trail leg folded,
    // one hand skimming the ground.
    if (free?.slide > .02 && hip) {
      const w = free.slide
      hip.position.y -= .42*w; hip.position.z -= .18*w
      turn('hip',X,-.28*w); turn('spine_02',X,.34*w); turn('neck',X,-.3*w)
      turn('upperleg_l',X,-1.25*w); turn('lowerleg_l',X,.18*w)
      turn('upperleg_r',X,-.55*w); turn('lowerleg_r',X,1.7*w)
      turn('upperarm_r',X,.85*w); turn('upperarm_l',X,-.6*w)
      turn('spine_03',Y,.3*w)
    }
    // Directional locomotion: pelvis opens toward travel while the chest
    // keeps facing, strafe leans in, backpedal sits back on the heels.
    const loco = free?.loco
    if (loco && (action.mode === 'ground' || action.mode === 'land')) {
      const open = Math.max(-.62,Math.min(.62,loco.dirAngle))*
        Math.max(loco.strafe,loco.backpedal*.55)
      turn('hip',Y,-open*.55)
      turn('spine_01',Y,open*.3)
      turn('spine_03',Z,-loco.strafeSide*.13*loco.strafe)
      turn('spine_02',X,-.17*loco.backpedal)
      both('upperarm',X,-.24*loco.backpedal)
      const step = Math.sin(t*(5+7*loco.sprint))*
        loco.strafe*(.3+.3*loco.jog)
      turn('upperleg_l',Z,step); turn('upperleg_r',Z,-step)
      // Sprint drive: chest pitches in, arms pump harder, head down.
      if (loco.sprint > .02) {
        const pump = Math.sin(t*11.5)*.34*loco.sprint
        turn('spine_02',X,.13*loco.sprint)
        turn('upperarm_l',X,pump); turn('upperarm_r',X,-pump)
        turn('head',X,.1*loco.sprint)
      }
    }
    // Turn in place: shoulders lead, hips and a shuffling step follow.
    if (free?.turn > .02) {
      const w = free.turn*free.turnSide*(1-.8*clipOn('turn'))
      turn('spine_03',Y,w*.34); turn('hip',Y,w*.2)
      turn('head',Y,w*.22)
      both('upperleg',X,-.3*free.turn*(1-.8*clipOn('turn')),-.12*free.turn*(1-.8*clipOn('turn')))
      both('upperarm',Z,.22*free.turn*(1-.8*clipOn('turn')),-.22*free.turn*(1-.8*clipOn('turn')))
    }
    // Idle variations: weight shift, neck/shoulder stretch, arm cross.
    if (free && free.idleTier > 0 && action.mode === 'ground') {
      const tier = free.idleTier*(1-.75*clipOn('talk','idle')), ph = t*.9
      turn('hip',Z,.05*Math.sin(ph)*Math.min(1,tier))
      turn('spine_03',Y,.14*Math.sin(ph*.53)*Math.min(1,tier))
      if (tier >= 2) {
        const stretch = sat(Math.sin(t*.45))*(tier >= 3 ? 1 : .7)
        turn('neck',Z,.3*stretch*Math.sin(t*.23))
        both('upperarm',Z,.5*stretch,-.5*stretch)
        turn('spine_02',X,-.12*stretch)
      }
      if (tier >= 3) {
        const cross = sat(Math.sin(t*.31+1.7))
        both('upperarm',X,-.55*cross)
        turn('lowerarm_l',Y,-1.15*cross)
        turn('lowerarm_r',Y,1.15*cross)
        turn('head',X,.14*cross)
      }
    }
    // Emotes (upper body; legs keep the idle stance underneath).
    if (free?.emote && free.emoteWeight > .01) {
      const w = free.emoteWeight, age = free.emoteAge
      if (free.emote === 'wave' && !(clip.name === 'wave' && clip.weight > .4)) {
        turn('upperarm_r',X,-2.65*w)
        turn('lowerarm_r',Z,-.5*w+Math.sin(age*9)*.55*w)
        turn('head',Z,-.14*w); turn('spine_03',Y,-.18*w)
      } else if (free.emote === 'point') {
        turn('upperarm_r',X,-1.52*w)
        turn('lowerarm_r',X,.12*w)
        turn('upperarm_l',X,.3*w)
        turn('spine_03',Y,-.3*w); turn('head',Y,-.24*w)
      } else if (free.emote === 'selfie') {
        turn('upperarm_l',X,-1.95*w); turn('upperarm_l',Z,.5*w)
        turn('lowerarm_l',X,-.35*w)
        turn('upperarm_r',X,-.7*w); turn('lowerarm_r',X,-1.9*w)
        turn('head',Z,.2*w); turn('head',X,-.12*w)
        turn('spine_03',Y,.22*w)
      } else if (free.emote === 'thumbs') {
        turn('upperarm_r',X,-.55*w); turn('lowerarm_r',X,-2.05*w)
        turn('upperarm_l',Z,.45*w)
        turn('head',X,-.16*w); turn('spine_03',X,-.1*w)
      }
    }
    // Vault: lead hand plants, legs split over the obstacle, chest low.
    if (free?.vaulting) {
      const u = sat(free.vault), arc = Math.sin(u*Math.PI)*(1-.88*clipOn('vault'))
      turn('spine_02',X,.5*arc); turn('spine_03',X,.3*arc)
      turn('upperarm_r',X,-1.25*arc); turn('lowerarm_r',X,.55*arc)
      turn('upperarm_l',X,.75*arc)
      turn('upperleg_l',X,-1.15*arc); turn('lowerleg_l',X,1.5*arc)
      turn('upperleg_r',X,.55*arc); turn('lowerleg_r',X,.9*arc)
      turn('head',X,-.3*arc)
    }
    // Wall climb / crawl: alternating reaches, body pressed to the wall.
    if (action.mode === 'wall' && free) {
      const ph = free.climbPhase, kw = 1-.85*clipOn('climb','climbup','hang')
      const reachL = Math.sin(ph)*kw, reachR = Math.sin(ph+Math.PI)*kw
      turn('upperarm_l',X,-.85*Math.max(0,reachL))
      turn('upperarm_r',X,-.85*Math.max(0,reachR))
      turn('upperleg_l',X,-.6*Math.max(0,reachR))
      turn('upperleg_r',X,-.6*Math.max(0,reachL))
      both('lowerleg',X,.7*kw)
      turn('spine_02',X,.18*kw)
      if (free.crawl) {
        both('upperarm',X,-.7); both('upperleg',X,-.8)
        both('lowerleg',X,1.25); turn('head',X,-.5)
      }
    }
    // Wall run: lean off the wall, arms windmill for balance.
    if (action.move === 'wallrun') {
      const ph = t*7
      turn('spine_03',Z,.3); turn('hip',Z,.18)
      turn('upperarm_l',X,Math.sin(ph)*.8)
      turn('upperarm_r',X,Math.sin(ph+Math.PI)*.8)
      turn('head',Z,-.24)
    }
    // Jump coil carried airborne, then landing prep reaches the feet
    // down and the hands forward before touchdown.
    if (free?.jumpCoil > .02 && action.mode === 'jump') {
      const w = free.jumpCoil
      both('upperleg',X,-.7*w); both('lowerleg',X,1.05*w)
      turn('spine_02',X,.4*w); both('upperarm',X,.55*w)
    }
    if (swing.landPrep > .02) {
      const w = swing.landPrep
      both('upperleg',X,-.42*w); both('lowerleg',X,.55*w)
      both('foot',X,-.3*w)
      both('upperarm',X,-.65*w)
      turn('spine_02',X,.26*w); turn('head',X,-.18*w)
    }
    if (free?.landRecover > .02 && action.mode === 'land' && hip) {
      const w = free.landRecover
      hip.position.y -= .14*w
      turn('spine_02',X,.3*w); both('upperarm',X,-.5*w)
    }
    // Swing shaping (physics untouched): catch reach with the free arm,
    // tension arc through the spine, release extension, flip tuck,
    // dive streamline.
    const hand = action.hand || 1
    if (swing.catch > .02) {
      const freeArm = hand > 0 ? '_r' : '_l'
      turn('upperarm'+freeArm,X,-1.05*swing.catch)
      turn('lowerarm'+freeArm,X,-.3*swing.catch)
      turn('spine_03',Y,(hand > 0 ? -1 : 1)*.22*swing.catch)
      both('upperleg',X,-.35*swing.catch)
    }
    if (swing.tension > .02) {
      const w = swing.tension
      turn('spine_01',X,-.09*w); turn('spine_02',X,-.11*w)
      turn('spine_03',X,-.08*w); turn('neck',X,.14*w)
      both('upperleg',X,.22*w); both('foot',X,.35*w)
    }
    if (swing.release > .02) {
      const w = swing.release
      turn('spine_02',X,-.16*w); both('upperarm',X,-.45*w)
      both('upperleg',X,.3*w); both('lowerleg',X,-.2*w)
      turn('head',X,-.2*w)
    }
    // The acrobat already somersaults the whole figure; add only the
    // tuck twist on top, enveloped over the flip (action.flip is a
    // one-tick request, so the overlay times it).
    if (swing.flip > 0) flipAge = .12
    else flipAge += dt
    // Parkour Space-flip tuck (root somersaults in parkour.frame;
    // tuck only here, never the flip clip stacked on top).
    if (free?.flipTuck > .02 && action.mode === 'air') {
      const w = free.flipTuck
      both('upperleg',X,-.85*w); both('lowerleg',X,1.15*w)
      turn('spine_01',X,.3*w); turn('spine_02',X,.34*w)
      both('upperarm',X,-.7*w); both('lowerarm',X,-.5*w)
      turn('head',X,.28*w)
    }
    if (flipAge < .75 && (action.mode === 'air' || action.mode === 'jump')) {
      const w = Math.sin(Math.min(1,flipAge/.75)*Math.PI)*(1-.75*clipOn('flip'))
      both('upperleg',X,-.45*w); both('lowerleg',X,.7*w)
      turn('spine_02',X,.22*w); turn('spine_03',Y,.3*w)
      both('upperarm',X,-.5*w); turn('head',X,.16*w)
    }
    if (swing.dive > 0) {
      both('upperarm',X,-.65); both('lowerarm',X,-.1)
      turn('spine_02',X,-.09); both('upperleg',X,.1)
      both('foot',X,.3); turn('head',X,-.18)
    }
    // Stride-style shaping (Dev anim lab; stride-settings.js, tuned
    // ground/vault/climb presets over the Mixamo clips). Additive on
    // top of the clip so footwork stays the clip's; the gait phase
    // advances at the preset's cadence, handling sets how fast the
    // shaping blends in and out.
    if (animSource === 'stride') {
      const vaulting = !!free?.vaulting
      const climbing = action.mode === 'wall' && !vaulting
      const grounded = loco && (action.mode==='ground'||action.mode==='land')
      if (grounded || vaulting || climbing) {
        const preset = vaulting ? STRIDE_PRESETS.vault
          : climbing ? STRIDE_PRESETS.climb : STRIDE_PRESETS.ground
        const probe = stridePose(preset,{speed:action.speed||0})
        stridePhase += dt*probe.cadenceHz*Math.PI*2
        const target = vaulting ? Math.sin(sat(free.vault)*Math.PI)
          : climbing ? .8 : 1
        strideAmp += (target-strideAmp)*
          (1-Math.exp(-probe.blendRate*dt))
        const turnIn = loco ? Math.max(-1,Math.min(1,
          loco.dirAngle*loco.strafe+loco.strafeSide*loco.strafe*.6)) : 0
        const p = stridePose(preset,{speed:action.speed||0,
          turn:turnIn,phase:climbing ? free.climbPhase : stridePhase})
        const w = strideAmp*(climbing ? 1-.6*clipOn('climb','climbup','hang')
          : vaulting ? 1-.55*clipOn('vault') : 1)
        if (w > .01) {
          turn('spine_02',X,p.torsoLean*w)
          turn('spine_01',X,p.torsoLean*.45*w)
          turn('head',X,p.headPitch*w)
          turn('spine_03',Z,p.bank*w); turn('hip',Z,(p.hipRoll+p.bank*.5)*w)
          turn('hip',Y,p.hipYaw*w); turn('spine_03',Y,p.shoulderYaw*w)
          const arm = Math.sin(p.armPhase)*p.armSwing*w
          turn('upperarm_l',X,arm); turn('upperarm_r',X,-arm)
          both('upperarm',Z,p.carriage*w,-p.carriage*w)
          both('lowerarm',X,-p.elbowBend*w)
          turn('lowerarm_l',Z,p.armFlop*w); turn('lowerarm_r',Z,-p.armFlop*w)
          if (grounded) {
            const leg = Math.sin(p.armPhase)*p.legSwing*.35*w
            turn('upperleg_l',X,leg); turn('upperleg_r',X,-leg)
            both('lowerleg',X,Math.max(0,Math.sin(p.armPhase-1.6))*
              p.kneeLift*.3*w,Math.max(0,Math.sin(p.armPhase+Math.PI-1.6))*
              p.kneeLift*.3*w)
          }
          if (hip) hip.position.y += p.hipBob*w
        }
      } else strideAmp += (0-strideAmp)*(1-Math.exp(-8*dt))
    }
    // Combat poses (expansion/combat.js): anticipation winds the
    // shoulder/hip back, strike snaps through with torso rotation,
    // recovery returns to guard. Same bones in FP and TP.
    const cb = action.combat
    if (cb?.name) {
      // Under a SupaVoxel combat clip the procedural pose mostly
      // fades out (a residue keeps the guard hand and weight shift).
      const clipFade = animSource === 'supavoxel' && clip.name === cb.name
        ? 1-.85*clip.weight : 1
      const wind = cb.wind*clipFade, strike = cb.strike*clipFade
      const side = cb.side || 1
      const lead = side > 0 ? '_r' : '_l', off = side > 0 ? '_l' : '_r'
      const punch = (arm,shoulder,elbow,twist) => {
        turn('upperarm'+arm,X,shoulder); turn('lowerarm'+arm,X,elbow)
        turn('spine_03',Y,twist); turn('spine_02',X,.10*strike)
        turn('hip',Y,twist*.55); turn('spine_01',X,.12*strike-.05*wind)
        turn('head',Y,-twist*.45)
        if (hip) hip.position.y-=.045*wind+.02*strike
      }
      if (cb.name==='jab'||cb.name==='airJab')
        punch('_r',-.55*wind-1.5*strike,-1.9*wind+.08*strike,-.18*wind-.34*strike)
      else if (cb.name==='cross'||cb.name==='airCross')
        punch('_l',-.5*wind-1.55*strike,-1.85*wind+.05*strike,.22*wind+.48*strike)
      else if (cb.name==='counter') {
        // Spinning backfist: coil the whole torso, then unwind
        // through the strike with the arm extended wide.
        turn('spine_03',Y,1.05*wind-1.15*strike); turn('hip',Y,.55*wind-.6*strike)
        turn('upperarm_r',X,-.9*strike); turn('upperarm_r',Z,-1.25*wind+.35*strike)
        turn('lowerarm_r',X,-1.6*wind-.12*strike)
        turn('head',Y,-.7*wind+.55*strike); turn('spine_02',X,.14*strike)
        if (hip) hip.position.y-=.07*wind
      } else if (cb.name==='sweep') {
        // Low scythe: hips drop, lead leg sweeps wide, one hand
        // plants toward the ground, torso counter-rotates.
        if (hip) hip.position.y-=.3*Math.max(wind,strike)
        turn('upperleg_r',X,-.55*wind-1.05*strike); turn('upperleg_r',Z,-.4*wind-1.35*strike)
        turn('lowerleg_r',X,1.35*wind+.1*strike)
        turn('upperleg_l',X,-.75*Math.max(wind,strike)); turn('lowerleg_l',X,1.5*Math.max(wind,strike))
        turn('spine_03',Y,.6*wind-.95*strike); turn('spine_02',X,.38*strike)
        turn('upperarm_l',X,-1.15*strike); turn('upperarm_r',X,.8*strike)
        turn('head',X,-.25*strike)
      }
      else if (cb.name==='hook') {
        turn('upperarm_l',X,-.6*wind-1.25*strike); turn('upperarm_l',Z,.85*wind-.55*strike)
        turn('lowerarm_l',X,-1.95*wind-1.15*strike)
        turn('spine_03',Y,.55*wind-.62*strike); turn('hip',Y,.3*wind-.4*strike)
      } else if (cb.name==='launcher'||cb.name==='finisher') {
        const w = cb.name==='finisher' ? 1.25 : 1
        turn('upperarm_r',X,.75*wind-2.25*strike*w); turn('lowerarm_r',X,-.7*wind-.15*strike)
        turn('spine_02',X,.32*wind-.22*strike); turn('spine_03',Y,-.3*wind-.25*strike)
        both('upperleg',X,-.45*wind); both('lowerleg',X,.7*wind)
        if (hip) hip.position.y -= .16*wind
      } else if (cb.name==='roundhouse'||cb.name==='airKick') {
        turn('upperleg_r',X,-.5*wind-1.65*strike); turn('upperleg_r',Z,-.35*wind-1.05*strike)
        turn('lowerleg_r',X,1.5*wind+.12*strike)
        turn('spine_03',Y,.5*wind-.85*strike); turn('hip',Y,.35*wind-.65*strike)
        turn('upperarm_l',X,-.8*strike); turn('upperarm_r',X,.7*strike)
        turn('spine_02',Z,.28*strike)
      } else if (cb.name==='flyingKick'||cb.name==='diveKick') {
        turn('upperleg_r',X,-1.72*strike); turn('lowerleg_r',X,.06*strike)
        turn('upperleg_l',X,.55*strike); turn('lowerleg_l',X,1.15*strike)
        turn('spine_02',X,-.18*strike); both('upperarm',X,.75*strike)
        turn('head',X,-.22*strike)
      } else if (cb.name==='groundPound') {
        both('upperarm',X,-2.4*wind+.9*strike); both('lowerarm',X,-.4*wind)
        turn('spine_02',X,-.25*wind+.55*strike); both('upperleg',X,-.8*wind-.3*strike)
        both('lowerleg',X,1.2*wind+.4*strike); turn('head',X,.3*strike)
      } else if (cb.name==='heal') {
        // Focus heal: both hands press to the chest, head bows --
        // readable in FP (hands in frame) and TP alike.
        both('upperarm',X,-.95*strike); both('lowerarm',X,-2.15*strike)
        turn('spine_02',X,.22*strike); turn('head',X,.34*strike)
        if (hip) hip.position.y-=.05*strike
      } else if (cb.name==='airSpin') {
        // 360 spin: arms wide, torso unwinds through the strike.
        turn('spine_03',Y,1.2*wind-1.5*strike); turn('hip',Y,.6*wind-.8*strike)
        both('upperarm',Z,1.15*Math.max(wind,strike),-1.15*Math.max(wind,strike))
        both('upperarm',X,-.5*strike); both('lowerarm',X,-.25*strike)
        turn('upperleg_r',X,-.9*strike); turn('lowerleg_r',X,.9*strike)
        turn('head',Y,-.8*wind+1*strike)
      } else if (cb.name==='airUpper') {
        turn('upperarm_r',X,.9*wind-2.6*strike); turn('lowerarm_r',X,-.8*wind-.1*strike)
        turn('spine_02',X,.4*wind-.35*strike); turn('head',X,-.3*strike)
        both('upperleg',X,-.6*wind+.35*strike); both('lowerleg',X,.9*wind)
        if (hip) hip.position.y-=.14*wind
      } else if (cb.name==='meteor'||cb.name==='ceilingDrop') {
        // Head-first spike: arms swept back in the fall, slam down.
        both('upperarm',X,1.15*wind+.9*strike); both('lowerarm',X,-.3*wind)
        turn('spine_02',X,-.3*wind+.6*strike); turn('head',X,.35*strike)
        turn('upperleg_r',X,-1.5*strike); turn('lowerleg_r',X,.08*strike)
        turn('upperleg_l',X,.5*strike); turn('lowerleg_l',X,1.2*strike)
      } else if (cb.name==='wallKick') {
        // One hand stays on the wall, the far leg kicks out.
        turn('upperarm_l',X,-1.7*Math.max(wind,strike))
        turn('upperarm_r',X,.7*strike)
        turn('upperleg_r',X,-.7*wind-1.75*strike); turn('lowerleg_r',X,1.5*wind+.05*strike)
        turn('spine_03',Y,.5*wind-.7*strike); turn('hip',Y,.3*wind-.45*strike)
      } else if (cb.name==='propThrow'||cb.name==='enemyThrow') {
        // Both hands overhead on the windup, hurl forward.
        both('upperarm',X,-2.75*wind-.7*strike); both('lowerarm',X,-.55*wind-.15*strike)
        turn('spine_02',X,-.3*wind+.42*strike); turn('head',X,-.2*wind+.15*strike)
        both('upperleg',X,-.4*wind,.25*wind); both('lowerleg',X,.6*wind)
        if (hip) hip.position.y-=.1*wind+.03*strike
      } else if (cb.name==='impactWeb'||cb.name==='tripWeb') {
        turn('upperarm_r',X,-1.58*strike); turn('lowerarm_r',X,-.05*strike)
        turn('upperarm_l',X,-1.2*strike); turn('lowerarm_l',X,-.2*strike)
        turn('spine_03',Y,-.3*strike)
        if (cb.name==='tripWeb'&&hip) hip.position.y-=.22*Math.max(wind,strike)
      } else if (cb.name==='webStrike'||cb.name==='webShot'||cb.name==='webYank') {
        turn('upperarm_r',X,-1.58*strike); turn('lowerarm_r',X,-.05*strike)
        turn('upperarm_l',X,.55*strike); turn('lowerarm_l',X,-.7*strike)
        turn('spine_03',Y,-.38*strike); both('upperleg',X,-.35*strike,.3*strike)
      }
      // Whole-body layer (core set): combat's pose envelope carries
      // twist/lean/dip per move, so every press rotates hips and
      // shoulders, loads and drives the spine, drops the hips in
      // the coil and steps the off leg in through the strike --
      // the arm is the last link, not the whole move. Same bones
      // in FP (hands/shoulders read it) and TP (full silhouette).
      if (cb.twist!==undefined && !['heal','webShot'].includes(cb.name)) {
        const tw=-side*cb.twist*clipFade, ln=(cb.lean||0)*clipFade
        turn('spine_03',Y,tw*.55); turn('spine_02',Y,tw*.3)
        turn('hip',Y,tw*.42); turn('head',Y,-tw*.38)
        turn('spine_02',X,ln*.7); turn('spine_01',X,ln*.45)
        turn('spine_03',Z,side*ln*.35) // shoulder roll into the hit
        if (hip) hip.position.y-=(cb.dip||0)*clipFade
        const groundedMove=['jab','cross','hook','launcher','finisher',
          'counter'].includes(cb.name)
        if (groundedMove) {
          // Step-in leg plants through the strike, rear leg drives.
          turn('upperleg'+off,X,-.62*strike+.3*wind)
          turn('lowerleg'+off,X,.55*wind+.18*strike)
          turn('upperleg'+lead,X,.48*strike-.2*wind)
          turn('lowerleg'+lead,X,.3*strike+.35*wind)
          turn('upperarm'+off,X,.5*strike) // off arm rips back
        }
      }
      // Guard hand stays up through every strike.
      if (!['roundhouse','airKick','flyingKick','diveKick','sweep','counter','heal','airSpin','wallKick','propThrow','enemyThrow','impactWeb','tripWeb','meteor','ceilingDrop'].includes(cb.name)) {
        turn('upperarm'+off,X,-.62*Math.max(wind,strike))
        turn('lowerarm'+off,X,-1.8*Math.max(wind,strike))
      }
    }
    // Swim breathing/head lift over the existing stroke.
    if (action.mode === 'swim' && free) {
      const bob = Math.sin(free.swimPhase*2)
      turn('head',X,-.14-.1*bob)
      turn('spine_03',Z,.08*bob)
    }
    return applied
  }
  return {apply,setSource,get source(){return animSource}}
}

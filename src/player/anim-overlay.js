import * as T from 'three'
import { swingPose } from './free-move.js'
import { STRIDE_PRESETS, stridePose } from './stride-settings.js'

// Procedural pose overlay for the free-movement layer, applied additively
// on top of the movement/acrobat solvers so every suit shell sharing the
// skeleton inherits it. That skeleton is the one body both views
// draw (first person hides only the head), so these poses are
// exactly the arms/legs seen from the eyes. Deltas are small rotations in character space: +X
// leans the torso forward / bends a knee, -X raises a limb forward, +Z
// abducts the left limb, +Y yaws left. Baked clips replace these poses
// slot by slot (see CLIP_SLOTS in free-move.js); the weights stay. The
// default source is the best-per-move 'hybrid' mix, not Mixamo alone.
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
  let firstPerson = false
  let stridePhase = 0, strideAmp = 0
  // FP realism timers (first person only; TP never reads them):
  // release finger-flick, landing arm brace, previous mode.
  let fpPrevMode = null, fpFlickAge = Infinity, fpBrace = 0, fpBraceImpact = 0
  const fpVec = new T.Vector3(), fpInvRoot = new T.Quaternion()
  // Rotate one bone by `angle` about a character-space axis, composed in
  // world space against the pose the solvers just drew (parent world
  // matrices are from that pose; deltas are small enough that stale
  // parents are indistinguishable, and no per-frame allocation occurs).
  function turn(name,ax,angle) {
    // Non-finite angle (Infinity from a division upstream) would
    // NaN the bone quaternion and vanish the whole model
    // (Nathan 2026-12-26: "sometimes it just disappears").
    if (!Number.isFinite(angle) || Math.abs(angle) < .0008) return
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

  // --- Baked clips, Mixamo + Mesh2Motion/SupaVoxel (lazy chunks;
  // procedural poses cover until loaded, and remain the fallback for
  // slots with no clip yet). Default 'hybrid' loads both libraries. ---
  let clipBones = null, clipData = null, animSource = 'hybrid'
  const bindWorld = new Map(), bindPos = new Map()
  root.updateMatrixWorld(true)
  for (const b of bones) {
    bindWorld.set(b.name,b.getWorldQuaternion(new T.Quaternion()))
    bindPos.set(b.name,b.getWorldPosition(new T.Vector3()))
  }
  // Best-per-move default ('hybrid', Nathan 2026-12-25): Mixamo
  // locomotion (proven), Mesh2Motion CC0 for the combat set and the
  // slots Mixamo lacks, Stride shaping on ground/vault/climb. The Dev
  // Anim lab still compares the three pure sources.
  // Launcher's Mesh2Motion clip barely moves (measured hand travel
  // ~2 cm), so the procedural uppercut keeps that slot.
  const SUPA_SLOTS = new Set(['jab','cross','hook','counter',
    'finisher','groundPound','airJab','airCross','airKick','webStrike',
    'backpedal','crouchwalk','swim','slide','wallrun','crawl'])
  // Clip-time remap: [attack hit progress (combat.js ATTACKS hit/dur),
  // clip strike-peak progress (measured hand/foot travel per clip)].
  // Linear attack progress put the hook's peak (clip .7) long after
  // its hit frame (.41); piecewise mapping lands peak on hit.
  const CLIP_TIME = {jab:[.375,.3],cross:[.386,.4],hook:[.414,.7],
    counter:[.36,.55],finisher:[.44,.4],groundPound:[.58,.75],
    airJab:[.39,.5],airCross:[.4,.4],airKick:[.43,.5],webStrike:[.57,.5]}
  const clipU = (name,u) => {
    const m = CLIP_TIME[name]; if (!m) return u
    const [hit,peak] = m
    return u <= hit ? peak*u/hit : peak+(1-peak)*(u-hit)/(1-hit)
  }
  const libs = {}
  function buildLib(mod) {
    // Both libraries bake to the same format (mixamo-bake.mjs /
    // supavoxel-bake.mjs); only the export prefix differs.
    const prefix = mod.MIXAMO_CLIPS ? 'MIXAMO' : 'SUPAVOXEL'
    const data = {}
    for (const [name,c] of Object.entries(mod[prefix+'_CLIPS']))
      data[name] = {...c,quat:decode(c.data),hip:decode(c.hip),
        lib:prefix==='MIXAMO'?'mixamo':'supavoxel'}
    const index = new Map(mod[prefix+'_BONES'].map((n,i) => [n,i]))
    const libBones = []
    const entryByName = new Map()
    for (const bone of bones) {
      if (!index.has(bone.name)) continue
      const entry = {bone,idx:index.get(bone.name),bind:bindWorld.get(bone.name),
        leg:/leg|foot|ball/.test(bone.name),parent:null,
        align:new T.Quaternion(),blended:new T.Quaternion()}
      libBones.push(entry); entryByName.set(bone.name,entry)
    }
    for (const entry of libBones) {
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
    for (const entry of libBones) {
      // Segment child in baked-bone order (hip->spine_01, spine_03->neck),
      // matching the bake; bone order would pick a leg/shoulder instead.
      const child = libBones.filter(e => e.parent === entry)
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
    return {data,bones:libBones}
  }
  function refreshClips() {
    const mix = libs.mixamo, supa = libs.supavoxel
    if (animSource === 'supavoxel') {
      clipData = supa?.data ?? null; clipBones = supa?.bones ?? []
    } else if (animSource === 'hybrid') {
      if (!mix && !supa) { clipData = null; clipBones = []; return }
      clipData = {...(mix?.data ?? {})}
      if (supa) for (const name of SUPA_SLOTS)
        if (supa.data[name]) clipData[name] = supa.data[name]
      clipBones = mix?.bones ?? supa.bones
    } else {
      clipData = mix?.data ?? null; clipBones = mix?.bones ?? []
    }
  }
  function setClips(mod) {
    const lib = buildLib(mod)
    libs[mod.MIXAMO_CLIPS ? 'mixamo' : 'supavoxel'] = lib
    refreshClips()
  }
  let mixamoMod = clipsOverride || null, supaMod = null
  function loadSupa() {
    if (supaMod) { setClips(supaMod); return }
    import('./supavoxel-clips.js').then(mod => {
      supaMod = mod; setClips(mod)
    }).catch(() => {})
  }
  if (clipsOverride) setClips(clipsOverride)
  else import('./mixamo-clips.js').then(mod=>{ mixamoMod=mod; setClips(mod) }).catch(() => {})
  if (!clipsOverride && animSource === 'hybrid') loadSupa()
  // Animation source. Default, and what Dev Mode off forces
  // (main.js), is 'hybrid': the best-per-move mix above. The Dev
  // Anim lab (Dev Mode only) can instead pick the pure sources to
  // compare: 'mixamo' Mixamo clips alone; 'supavoxel' the
  // Mesh2Motion CC0 clips baked by scripts/supavoxel-bake.mjs
  // (locomotion, combat and NPC variants); 'stride' Mixamo clips
  // plus Stride-style shaping from stride-settings.js below. The
  // SupaVoxel chunk lazy-loads for 'hybrid' as well as 'supavoxel'.
  function setSource(source) {
    animSource = source
    clip.name = null; clip.weight = 0
    prev.name = null; prev.weight = 0
    refreshClips()
    if (source === 'supavoxel' || source === 'hybrid') loadSupa()
  }
  const clip = {name:null,time:0,weight:0,rate:1,leg:1,hipY:1,hold:false}
  // Outgoing clip of a crossfade (see applyClip). `hold` marks a
  // combat-clock clip: it freezes on its last sampled pose while
  // fading instead of free-running and wrapping to frame 0.
  const prev = {name:null,time:0,weight:0,rate:1,leg:1,hipY:1,hold:false}
  const want = {name:null,weight:0,rate:1,leg:1,hipY:1}
  const qA = new T.Quaternion(), qB = new T.Quaternion()
  const qDesired = new T.Quaternion(), qSolver = new T.Quaternion()
  function sampleClip(c,time,idx,out,hold=false) {
    // Held (combat-clock) clips clamp to the last frame instead of
    // wrapping/interpolating back into frame 0 at the end.
    // A non-finite clock (catchAge is Infinity until a fast
    // catch) must never sample: pos NaN made every bone
    // quaternion NaN and the whole body vanished mid-swing --
    // in first person, no hand on the web at all (Nathan
    // 2026-12-26; joints measured NaN in swing, both views).
    if (!Number.isFinite(time)) time = 0
    const pos = hold ? Math.max(0,Math.min(time*c.fps,c.frames-1))
      : (((time % c.dur)+c.dur) % c.dur)*c.fps
    const f0 = Math.floor(pos) % c.frames
    const f1 = hold ? Math.min(f0+1,c.frames-1) : (f0+1) % c.frames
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
    if (action.combat?.name && clipData[action.combat.name]?.lib === 'supavoxel')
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
    // Crossfade on a clip change: the outgoing clip keeps fading
    // from its current pose while the incoming one starts at once.
    // The old single slot first decayed the old clip to <.05 before
    // swapping (~.25 s from a locomotion weight), so a jab chained
    // at .21 s never showed its own clip before the cross replaced
    // it, the hook arrived after its hit frame, and every
    // locomotion<->combat boundary dipped through the bare solver
    // pose. Rates only: attack timing/balance are untouched, and the
    // fade (11/s, the old decay rate) is down to ~.09 by the
    // shortest chain interval, so dropping an older prev on a
    // rapid re-change discards only that much weight.
    if (w.name !== clip.name) {
      if (w.name && w.name === prev.name) {
        // Flip back to the clip still fading out: swap slots so its
        // phase and weight carry on instead of restarting.
        const held = {...clip}; Object.assign(clip,prev)
        Object.assign(prev,held)
      } else {
        if (clip.name && clip.weight > .01) Object.assign(prev,clip)
        else { prev.name = null; prev.weight = 0 }
        clip.name = w.name; clip.time = 0; clip.weight = 0
        clip.hold = false
      }
    }
    if (clip.name) {
      // Combat and crossfading clips must read by the hit frame
      // (~.15 s), so they rise at the fade rate; a lone locomotion
      // fade-in from nothing keeps the gentler rate.
      const rise = prev.name || action.combat?.name === clip.name ? 11 : 7
      clip.weight += (w.weight-clip.weight)*(1-Math.exp(-rise*dt))
      clip.rate = w.rate; clip.leg = w.leg; clip.hipY = w.hipY
    }
    if (prev.name) {
      prev.weight += (0-prev.weight)*(1-Math.exp(-11*dt))
      if (!prev.hold) prev.time += dt*prev.rate
      if (prev.weight < .01) { prev.name = null; prev.weight = 0 }
    }
    const c = clip.name ? clipData[clip.name] : null
    if (c) {
      clip.hold = c.lib === 'supavoxel' &&
        action.combat?.name === clip.name
      if (clip.hold)
        clip.time = clipU(clip.name,action.combat.u || 0)*c.dur
      else if (clip.name === 'swing') clip.time = Number.isFinite(action.catchAge) ? action.catchAge : (action.age || 0)
      else if (clip.name === 'flip') clip.time = flipAge*1.6
      else if (clip.name === 'land') clip.time = (action.age || 0)*1.1
      else if (clip.name === 'jump') clip.time = .35+(action.age || 0)*.95
      else if (clip.name === 'vault' && free?.vaulting) clip.time = .1+free.vault*1.1
      else if (clip.name === 'roll' && free?.dodge > 0) clip.time = (1-free.dodge)*c.dur
      else clip.time += dt*clip.rate
    }
    // Outgoing first, then incoming over it: the second pass
    // snapshots the first pass's pose as its base, so the result is
    // solver -> prev (prev.weight) -> clip (clip.weight), a true
    // crossfade with no solver dead zone in between.
    for (const state of [prev,clip]) {
      if (!state.name || state.weight < .01) continue
      const data = clipData[state.name]
      if (!data) continue
      const hipBone = byName.get('hip')
      // Snapshot solver worlds before overwriting any local, or a
      // child's "solver pose" already contains its parent's clip pose.
      const bonesFor = libs[data.lib]?.bones ?? clipBones
      for (const entry of bonesFor)
        entry.bone.getWorldQuaternion(entry.solver ??= new T.Quaternion())
      for (const entry of bonesFor) {
        const pos = sampleClip(data,state.time,entry.idx,qDesired,state.hold)
        qDesired.premultiply(rootQ).multiply(entry.align).multiply(entry.bind)
        const weight = state.weight*(entry.leg ? state.leg : 1)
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
          const f0 = Math.floor(pos) % data.frames
          hipBone.position.x += data.hip[f0*3]/1000*state.weight*.6
          hipBone.position.y += data.hip[f0*3+1]/1000*state.weight*state.hipY
          hipBone.position.z += data.hip[f0*3+2]/1000*state.weight*.4
        }
      }
      applied = true
    }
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
    // Stride-style shaping (stride-settings.js, tuned
    // ground/vault/climb presets; part of the default 'hybrid' mix
    // and of the Dev lab's pure 'stride' source). Additive on
    // top of the clip so footwork stays the clip's; the gait phase
    // advances at the preset's cadence, handling sets how fast the
    // shaping blends in and out.
    if (animSource === 'stride' || animSource === 'hybrid') {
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
          turn:turnIn,phase:climbing ? (free?.climbPhase ?? stridePhase) : stridePhase})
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
    // recovery returns to guard. Poses the TP skeleton here; the
    // FP sees this same envelope on the real body.
    const cb = action.combat
    if (cb?.name) {
      // Under a SupaVoxel combat clip the procedural pose mostly
      // fades out (a residue keeps the guard hand and weight shift).
      const clipFade = clipData?.[clip.name]?.lib === 'supavoxel' && clip.name === cb.name
        ? 1-.85*clip.weight : 1
      const wind = (cb.wind||0)*clipFade, strike = (cb.strike||0)*clipFade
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
        // readable in TP and FP alike, on the real body.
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
      // the arm is the last link, not the whole move. TP reads the
      // full silhouette here; FP reads it through the camera motion
      // and the FP hands are these same hands.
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
    // First-person arm carriage: the same real arms, carried a
    // little forward of the third-person pose so the hands enter
    // the bottom of the frame at idle/run and the free hand reads
    // during a swing, the way a runner's hands do. Combat, vault
    // and swim poses already put the hands where the action is, so
    // they are left alone; the web arm on a swing is only eased
    // forward so it enters the top of the frame instead of hiding
    // behind the eye. Third person never sees any of this.
    // FP realism timers: finger flick on release, arm brace on a
    // landing, tracked across modes whether or not a branch below
    // consumes them this tick.
    if (firstPerson) {
      if (fpPrevMode === 'swing' && action.mode !== 'swing') fpFlickAge = 0
      else fpFlickAge += dt
      if (fpPrevMode !== 'land' && action.mode === 'land' &&
          (action.impact || 0) > 5) {
        fpBrace = 1; fpBraceImpact = Math.min(1,(action.impact || 0)/26)
      } else fpBrace = Math.max(0,fpBrace-dt*2.4)
      fpPrevMode = action.mode
      // Look-down torso lean (spine half; eye half in
      // first-person.js): fed action.lookPitch when wired, absent
      // = no lean. The chest tips with the head over the feet.
      if (Number.isFinite(action.lookPitch)) {
        const lean = Math.min(1,Math.max(0,(action.lookPitch-.45)/.9))
        const w = lean*lean*(3-2*lean)
        turn('spine_02',X,.16*w); turn('spine_01',X,.09*w)
        turn('neck',X,-.12*w)
      }
      // Dodge lean: shoulders and hips roll into the evade over
      // the dodge envelope, head counter-rolls to keep the eyes
      // level-ish, arms sweep across. Camera roll is the lens's
      // half (first-person.js dodgeLean, same envelope).
      if (free?.dodge > .02) {
        const side = Math.sign(free.loco?.strafeSide || 1)
        const w = free.dodge
        turn('spine_03',Z,-side*.3*w); turn('hip',Z,-side*.16*w)
        turn('head',Z,side*.18*w)
        turn('upperarm_l',X,-.7*w); turn('upperarm_r',X,.35*w)
        if (hip) hip.position.y -= .05*w
      }
    } else { fpPrevMode = action.mode; fpFlickAge = Infinity; fpBrace = 0 }
    if (firstPerson && action.mode === 'wall' && !free?.vaulting) {
      // FP climb / ledge hang on the real arms. Hand-over-hand:
      // the reaching hand's fingers open, then curl into the grip
      // as it plants, alternating on climbPhase; the body sways a
      // little toward the planted hand. At a near standstill it
      // reads as a one-hand hang: left hand gripped overhead,
      // body pendulum-swaying under it, free arm dangling.
      const ph = free?.climbPhase || 0
      const moving = (action.speed || 0) > 1.2
      if (moving) {
        for (const [arm,reach] of [['_l',Math.sin(ph)],['_r',Math.sin(ph+Math.PI)]]) {
          const grip = Math.max(0,reach)**2 // planted half of the cycle
          const open = Math.max(0,-reach)
          for (const d of ['index','middle','ring','pinky'])
            for (let k2=1;k2<=3;k2++)
              turn(d+'_0'+k2+arm,Z,.55*grip-.3*open)
          turn('thumb_01'+arm,Z,.3*grip)
        }
        turn('spine_03',Z,Math.sin(ph)*.07)
        turn('hip',Z,Math.sin(ph)*.045)
        turn('spine_02',X,.06)
      } else {
        const sway = Math.sin(t*1.35)*.055
        turn('upperarm_l',X,-.5); turn('lowerarm_l',X,-.25)
        for (const d of ['index','middle','ring','pinky'])
          for (let k2=1;k2<=3;k2++) turn(d+'_0'+k2+'_l',Z,.55)
        turn('spine_03',Z,sway); turn('hip',Z,sway*.7)
        turn('upperarm_r',X,.25+Math.sin(t*1.35-.6)*.12)
        turn('head',Z,-sway*.6)
      }
    } else if (firstPerson && action.mode !== 'swim' && !free?.vaulting) {
      if (action.combat?.name) {
        // FP combat carriage (Nathan 2026-12-26: combat not
        // immersive in FP; reference video guard fists at the
        // bottom of the frame, strikes entering frame). The
        // procedural pose is faded under SupaVoxel clips and
        // the guard hand sat below the frame, so FP adds its
        // own guard lift on the real arms: both fists carried
        // up into the lower frame, the striking arm driven
        // further forward through the strike envelope. Camera
        // punch/lean already rides the same envelope
        // (first-person.js). TP never sees this.
        const cb2 = action.combat
        const lead2 = (cb2.side || 1) > 0 ? '_r' : '_l'
        const off2 = lead2 === '_r' ? '_l' : '_r'
        // Impact-layer carriage (pose.carriage): air/wall strikes
        // carry the striking hand inward and lift both hands so
        // they stay framed; the guard hand stays up through the
        // strike and settles in recovery.
        const carry = cb2.carriage || {}
        const inward = carry.inward || 0, lift = carry.lift || 0
        const guard = carry.guard ?? .35, fwd = carry.forward || 0
        turn('upperarm'+off2,X,-.4-.35*guard-.3*lift)
        turn('lowerarm'+off2,X,-.75)
        turn('upperarm'+off2,Z,(off2==='_l'?-1:1)*.18*guard)
        turn('upperarm'+lead2,X,-.35-.55*(cb2.strike||0)-.35*lift-.25*fwd)
        turn('lowerarm'+lead2,X,-.5+.35*(cb2.strike||0))
        turn('upperarm'+lead2,Z,(lead2==='_l'?-1:1)*.55*inward)
        // Fists, not open hands, in the guard.
        for (const arm of ['_l','_r'])
          for (const d of ['index','middle','ring','pinky'])
            for (let k2=1;k2<=3;k2++) turn(d+'_0'+k2+arm,Z,.42)
      } else if (action.mode === 'swing') {
        // action.hand > 0 is the LEFT arm (tailor spool side>0
        // is _l; fiber reel 0). This carriage previously eased
        // the wrong arm and put the gesture on the free hand,
        // so the web hand hid behind the eye (Nathan
        // 2026-12-26: "I don't see my hand while swinging").
        const web = (action.hand || 1) > 0 ? '_l' : '_r'
        const freeArm = web === '_l' ? '_r' : '_l'
        turn('upperarm'+freeArm,X,-2.25); turn('lowerarm'+freeArm,X,-.3)
        turn('upperarm'+freeArm,Z,freeArm==='_l'?.45:-.45)
        // The swing torso is prone and the solver raises the
        // web arm overhead toward the anchor -- behind the eye
        // in FP, free arm pointing at the ground below frame
        // (Nathan 2026-12-26: no hand visible swinging; capture
        // confirmed neither arm in frame). Carriage compensates
        // the prone pitch: web arm eased down a little from
        // overhead into the upper frame, free arm raised well
        // past horizontal so its hand enters the lower frame.
        turn('upperarm'+web,X,1.2); turn('lowerarm'+web,X,-.18)
        turn('upperarm'+web,Z,web==='_l'?1.15:-1.15)
        // The web-shoot gesture on the real finger bones
        // (Nathan's TASM POV reference): index and pinky
        // extended, middle and ring pressed to the palm
        // trigger, thumb tucked -- readable close-up in FP.
        for (const d of ['index','pinky'])
          for (let k2=1;k2<=3;k2++) turn(d+'_0'+k2+web,Z,-.34)
        // Grip tightens with line tension: the trigger fingers
        // press harder and the thumb locks as the load builds.
        const load = Math.min(1,Math.max(0,action.tension || 0))
        for (const d of ['middle','ring'])
          for (let k2=1;k2<=3;k2++) turn(d+'_0'+k2+web,Z,.52+.3*load)
        turn('thumb_01'+web,Z,.3+.25*load)
      } else if (action.move === 'wallrun') {
        // Wall-run hand brush: the wall-side hand skims the wall
        // for balance (fingers trailing, light contact pulses at
        // stride rate), the free arm windmills into frame. Wall
        // side from action.runWall in character space.
        let side = 1
        if (action.runWall) {
          fpInvRoot.copy(rootQ).invert()
          fpVec.set(action.runWall.x,0,action.runWall.z)
            .applyQuaternion(fpInvRoot)
          side = fpVec.x >= 0 ? 1 : -1
        }
        const brush = side > 0 ? '_l' : '_r'
        const freeArm = brush === '_l' ? '_r' : '_l'
        const skim = .5+.5*Math.sin(t*7)
        turn('upperarm'+brush,X,-.35-.3*skim)
        turn('upperarm'+brush,Z,(brush==='_l'?1:-1)*(.75+.2*skim))
        turn('lowerarm'+brush,X,-.15)
        for (const d of ['index','middle','ring','pinky'])
          for (let k2=1;k2<=3;k2++) turn(d+'_0'+k2+brush,Z,-.18+.22*skim)
        turn('upperarm'+freeArm,X,-.9+Math.sin(t*7+Math.PI)*.45)
        turn('lowerarm'+freeArm,X,-.5)
        turn('spine_03',Z,side*.12)
      } else if (action.mode === 'ground' || action.mode === 'land') {
        // Guard carriage on foot: fists up at the bottom of the
        // frame (reference video), not hanging below it. At a run
        // the arms swing phase-locked to the stride (the same
        // stridePhase the bob rides, opposite arm to foot), the
        // guard relaxing as pace builds.
        const pace = Math.min(1,Math.max(0,((action.speed || 0)-2.2)/7))
        const swingArm = Math.sin(stridePhase)*.62*pace
        both('upperarm',X,-.72+.3*pace+swingArm,-.72+.3*pace-swingArm)
        both('lowerarm',X,-.82+.25*pace+Math.max(0,swingArm)*.3,
          -.82+.25*pace+Math.max(0,-swingArm)*.3)
        both('upperarm',Z,-.16,.16)
        // Landing brace: both hands reach forward-down to take
        // the fall, knees dip with the camera spring, then it
        // all eases back to guard over ~0.4 s.
        if (fpBrace > .01) {
          const w = fpBrace*fpBrace*(.4+.6*fpBraceImpact)
          both('upperarm',X,-.85*w); both('lowerarm',X,.35*w)
          both('upperleg',X,-.3*w); both('lowerleg',X,.45*w)
          turn('spine_02',X,.22*w)
          if (hip) hip.position.y -= .07*w
        }
      } else {
        both('upperarm',X,-.55); both('lowerarm',X,-.45)
        // Release finger flick: the web hand lets go -- fingers
        // snap open and trail, then relax -- over ~0.3 s, on the
        // hand that held the line.
        if (fpFlickAge < .32) {
          const web = (action.hand || 1) > 0 ? '_l' : '_r'
          const u = fpFlickAge/.32
          const flick = Math.sin(Math.min(1,u*1.15)*Math.PI)
          turn('upperarm'+web,X,-.5*flick)
          turn('lowerarm'+web,X,.3*flick)
          for (const d of ['index','middle','ring','pinky'])
            for (let k2=1;k2<=3;k2++)
              turn(d+'_0'+k2+web,Z,-.5*flick*(1-u*.5))
          turn('thumb_01'+web,Z,-.3*flick)
        }
      }
    }
    return applied
  }
  return {apply,setSource,setFirstPerson(on){firstPerson=!!on},
    get source(){return animSource}}
}

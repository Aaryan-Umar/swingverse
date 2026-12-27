// Native traffic reacting to the player, without touching the fleet's
// routes, models, lights or timing. The fleet (world/street/fleet.js)
// poses every car as a pure function of time: queues run their circuits
// (Sunset, ./routes.js) or the Manhattan grid on a 30 s signal cycle, and
// nothing in that solver knows the player exists. So a reacting car is
// posed at an earlier time on its own route: a per-car time lag grows
// while the driver brakes for the player, holds while they wait in front
// of them, and shrinks as they pull away and catch their queue back up.
// The car never leaves its lane, its heading/wheels/brake lights come
// from the lagged pose, and routing/despawn/density of the native system
// are untouched. The same state machine drives the Manhattan overlay in
// expansion/streetlife.js, where the fleet's positions function is not
// reachable and the lag is applied as a holdback distance instead.
//
// `shared` is the wiring from the expansion: {player:{x,y,z,vy}|null,
// density:0..1, honk:fn|null}. It is read every call, so the traffic
// density setting and the player's whereabouts stay live.
export const STREET_Y = -19.2
export const STOP_GAP = 3.6 // bumper gap a driver leaves the player
const LEADER_GAP = 2 // bumper gap behind a held car ahead
const SIZES = {bus:[2.3,10.7],truck:[2.2,6.6],van:[2.1,5.5],
  wagon:[1.9,4.6],taxi:[1.9,4.6],sedan:[1.9,4.6]}
export const carSize = type => SIZES[type] ?? SIZES.sedan

// Deterministic thinning for the traffic density setting: the same cars
// are kept at a given density, so changing it does not reshuffle traffic.
export const densityKeep = (id,scale) =>
  scale >= 1 || ((id*2654435761)>>>0)%1000/1000 < scale

// What a native driver does about the player. `gap` is the bumper gap to
// the player along the car's heading (negative once alongside/past),
// `across` the player's lateral offset from the lane centre, heights in
// metres above the street. Pure, so the triggers are unit-testable.
export function nativeReaction({gap,across,speed=0,playerHeight,wid=1.9,len=4.6,
    wasInLane=false,playerVy=0}) {
  // A player dropping fast into the lane is braked for before they
  // arrive: at vy < -4 the height in ~0.45 s is what matters, so the
  // driver is already slowing instead of meeting them at full pace
  // the frame they cross head height. Rising (swing pendulum) or
  // merely passing overhead low and level does not trigger it.
  const droppingIn = playerVy < -4 && playerHeight >= 3.4 &&
    playerHeight+playerVy*.45 < 3.4
  // Hysteresis: once a driver is braking for the player, the player
  // must clear the lane by a wider margin before they pull away, so a
  // player on the lane edge cannot toggle the obstacle on and off.
  const inLane = Math.abs(across) < wid/2+(wasInLane ? 1.15 : .85) &&
    (playerHeight < 3.4 || droppingIn) && gap > -1
  const onRoof = Math.abs(across) < wid/2+.3 && gap < 0 && gap > -len &&
    playerHeight >= 1.1 && playerHeight < 3.6
  return {
    inLane,onRoof,droppingIn,
    brake:inLane && gap < 36,
    stop:inLane && gap < 11,
    // Honk while closing, and keep honking (rate-limited by the caller)
    // at a player standing in front of the stopped car. Not at one
    // still falling out of the sky — brake first, honk on arrival.
    honk:inLane && playerHeight < 3.4 && gap < 30 &&
      (speed > 2 || gap < 11),
    speedCap:onRoof ? 3.5 : Infinity, // crawl with a rider on the roof
    obstacleGap:inLane ? Math.max(0,gap) : Infinity
  }
}

// Obstacle a driver brakes for when a pedestrian is crossing ahead:
// bumper gap to the nearest crosser in the lane, or about to step
// into it in time to meet the car. The old half-second lookahead
// braked too late for a crosser stepping off the kerb: at 8 m/s a
// pedestrian 3.2 m out from the lane centre 12 m ahead was nosed
// into (gap -0.9 m) because braking only began once they were
// within the lane band. So a crosser outside the band is yielded to
// when their time in the band overlaps the car's time occupying
// their line (bumper arrival to tail clearing, .45 s of margin
// either way) — and not when they will have cleared, or only step
// in, after the car has passed, which was phantom braking for a
// zebra already emptying. A stopped car judges arrival at a crawl
// pace, so it still holds for someone stepping in just ahead.
// `peds` is the expansion's pooled crossing list {x,z,vx,vz} (only
// people committed to crossing are published); empty (the common
// case) costs one length check. Returns Infinity clear.
export function pedObstacle({x,z,dx,dz,len=4.6,wid=1.9,speed=8},peds) {
  if (!peds?.length) return Infinity
  const band = wid/2+.55
  const pace = Math.max(speed,3)
  let best = Infinity
  for (const ped of peds) {
    const rx = ped.x-x, rz = ped.z-z
    if (rx*rx+rz*rz > 55*55) continue
    const gap = rx*dx+rz*dz-len/2
    if (gap <= -1.5 || gap >= best) continue
    const across = rx*-dz+rz*dx
    if (Math.abs(across) < band) { best = Math.max(0,gap); continue }
    // Outside the band: when (if ever) they cross it, from their
    // lateral pace toward it. Walking away or along the pavement
    // never enters, however close the line ahead.
    const vAcross = (ped.vx||0)*-dz+(ped.vz||0)*dx
    if (across*vAcross >= 0) continue
    const tIn = (Math.abs(across)-band)/Math.abs(vAcross)
    const tOut = (Math.abs(across)+band)/Math.abs(vAcross)
    const ahead = Math.max(0,gap)
    if (tIn < (ahead+len)/pace+.45 && tOut > ahead/pace-.45)
      best = ahead
  }
  return best
}

// The speed a driver wants: their native pace, plus a catch-up margin
// while they are behind it (hold = metres behind the native pose, lag =
// seconds), limited by an obstacle ahead. The closing profile brakes
// early and gently, firming as the gap closes, and stops at stopGap.
export function desiredSpeed({obstacleGap=Infinity,obstacleSpeed=0,
    nativeSpeed=0,hold=0,lag=0,speedCap=Infinity,stopGap=STOP_GAP}) {
  const behind = Math.max(hold,lag*3.5)
  let v = nativeSpeed+(behind > .15 ? Math.min(3.2,.7+behind*.28) : 0)
  if (Number.isFinite(obstacleGap)) {
    const excess = obstacleGap-stopGap
    const closing = excess > 0
      ? Math.min(Math.sqrt(2*1.35*excess),excess*.5+.2)
      : excess*.9
    v = Math.min(v,Math.max(0,obstacleSpeed+closing))
    if (obstacleGap <= stopGap+.9 && obstacleSpeed < .4) v = 0
  }
  return Math.min(v,speedCap)
}

// One dynamics step for a held car: rendered speed chases the desired
// speed with accel/brake and jerk limits, hold integrates how far behind
// the native pose the car has fallen, and lag grows/shrinks so sampling
// the route at (time - lag) renders that speed. Lagged speed is the
// native speed at the sampled time; the lag rate is capped so catching
// up never fast-forwards the car through its route.
export function stepHeldCar(state,{dt,nativeSpeed=0,laggedSpeed,
    obstacleGap=Infinity,obstacleSpeed=0,speedCap=Infinity,stopGap}) {
  let vDes = desiredSpeed({obstacleGap,obstacleSpeed,nativeSpeed,
    hold:state.hold,lag:state.lag,speedCap,stopGap})
  // Stopped latch: once fully stopped for an obstacle, stay stopped
  // until it clearly opens up. Without it a gap wobbling across the
  // hard-zero band toggles the desired speed and the car creeps and
  // settles over and over in front of the player.
  if (state.stopped) {
    if (!Number.isFinite(obstacleGap) || obstacleSpeed > .6 ||
        obstacleGap > (stopGap ?? STOP_GAP)+1.6) state.stopped = false
    else vDes = 0
  }
  if (vDes === 0 && state.speed < .05 && Number.isFinite(obstacleGap))
    state.stopped = true
  const jerk = vDes < state.speed ? 8 : 5
  const wanted = Math.max(-5.6,Math.min(2.3,(vDes-state.speed)*2.2))
  state.accel += Math.max(-jerk*dt,Math.min(jerk*dt,wanted-state.accel))
  state.accel = Math.max(-5.6,Math.min(2.3,state.accel))
  state.speed = Math.max(0,state.speed+state.accel*dt)
  if (vDes === 0 && state.speed < .03) { state.speed = 0; state.accel = Math.min(state.accel,0) }
  if (state.hold < .05 && state.lag < .05 && !Number.isFinite(obstacleGap) &&
      speedCap === Infinity)
    state.speed = Math.min(state.speed,nativeSpeed)
  state.hold = Math.max(0,state.hold+(nativeSpeed-state.speed)*dt)
  const rate = Math.max(-.45,Math.min(1,
    1-state.speed/Math.max(laggedSpeed ?? nativeSpeed,3)))
  state.lag = Math.max(0,state.lag+rate*dt)
  state.braking = state.accel < -.55 ||
    (state.speed < .3 && obstacleGap < 11)
  return state
}

export const newHeldCar = (speed=0) => ({lag:0,hold:0,speed,accel:0,
  braking:false,honkCd:0,x:0,z:0,dx:0,dz:1,nativeSpeed:speed,seen:-9})

// Wrap a native positions(out,time,meters,speed,motion,around,radius,
// active,near) function (fleet drive()) so cars brake, honk and stop for
// the player and the density setting thins the moving fleet. Parked cars
// are not in `cars` and are never touched. Every caller (renderer,
// colliders, lights, sound) sees the same lagged poses.
export function createNativeTraffic({cars,positions,shared}) {
  const states = new Map()
  const scratch = {
    out:new Float32Array(cars.length*4),meters:new Float32Array(cars.length),
    speed:new Float32Array(cars.length),motion:new Float32Array(cars.length*2),
    active:[],near:positions.narrow?.()
  }
  let lastTime = null, honkCd = 0

  function wrapped(out,time,meters,speed,motion,around,radius=120,active,near) {
    positions(out,time,meters,speed,motion,around,radius,active,near)
    const scale = shared.density ?? 1
    if (scale < 1) {
      const ids = active ?? cars.map((_,i) => i)
      for (const id of ids) {
        if (densityKeep(id,scale)) continue
        out[4*id] = 1e6+id; out[4*id+1] = 1e6
        if (speed) speed[id] = 0
        if (motion) motion[2*id] = 0
      }
      if (active)
        for (let i=active.length-1;i>=0;i--)
          if (!densityKeep(active[i],scale)) active.splice(i,1)
    }
    const player = shared.player
    if (!player || scale <= 0) return
    const playerHeight = player.y-STREET_Y
    if (playerHeight > 42 && !states.size) return

    // Dynamics advance once per distinct time, however many callers ask.
    const dt = lastTime === null ? 0 : Math.min(.1,Math.max(0,time-lastTime))
    if (time > (lastTime ?? -Infinity)) lastTime = time
    honkCd = Math.max(0,honkCd-dt)

    // Native poses/speeds near the player, whatever the caller asked for
    // (the renderer only asks for speeds near the kerb).
    positions(scratch.out,time,scratch.meters,scratch.speed,scratch.motion,
      player,125,scratch.active,scratch.near)
    const nearIds = scratch.active.filter(id => densityKeep(id,scale))
    const nativePose = id => ({x:scratch.out[4*id],z:scratch.out[4*id+1],
      dx:scratch.out[4*id+2],dz:scratch.out[4*id+3]})
    // Rendered pose: last frame's lagged pose for a held car, else native.
    const rendered = new Map()
    for (const id of nearIds) {
      const s = states.get(id)
      rendered.set(id,s && (s.lag > .02 || s.hold > .05)
        ? {x:s.x,z:s.z,dx:s.dx,dz:s.dz} : nativePose(id))
    }

    if (dt > 0) {
      for (const id of nearIds) {
        const pose = rendered.get(id)
        const dist = Math.hypot(pose.x-player.x,pose.z-player.z)
        let s = states.get(id)
        if (!s && dist > 62) continue
        const [wid,len] = carSize(cars[id].type)
        const relX = player.x-pose.x, relZ = player.z-pose.z
        const gap = relX*pose.dx+relZ*pose.dz-len/2
        const across = relX*-pose.dz+relZ*pose.dx
        const nativeSpeed = scratch.speed[id]
        const react = nativeReaction({gap,across,
          speed:s ? s.speed : nativeSpeed,playerHeight,wid,len,
          wasInLane:!!s?.inLane,playerVy:player.vy||0})
        if (s) s.inLane = react.inLane
        // Obstacle: the player, or a held car ahead in this lane (the
        // queue behind a stopped car stops too; native spacing is left
        // alone when nobody is held).
        let obstacleGap = react.obstacleGap, obstacleSpeed = 0
        let stopGap = STOP_GAP
        for (const otherId of nearIds) {
          if (otherId === id) continue
          const o = states.get(otherId)
          if (!o || (o.hold < .05 && o.lag < .02 && !o.braking)) continue
          const op = rendered.get(otherId)
          const rx = op.x-pose.x, rz = op.z-pose.z
          const ahead = rx*pose.dx+rz*pose.dz
          const side = rx*-pose.dz+rz*pose.dx
          const [,oLen] = carSize(cars[otherId].type)
          const leaderGap = ahead-(len+oLen)/2
          if (leaderGap > -1 && leaderGap < 36 && Math.abs(side) < 1.65 &&
              leaderGap < obstacleGap) {
            obstacleGap = Math.max(0,leaderGap)
            obstacleSpeed = o.speed; stopGap = LEADER_GAP
          }
        }
        const engaged = Number.isFinite(obstacleGap) ||
          react.speedCap < Infinity || (s && (s.hold > .05 || s.lag > .02))
        if (!engaged) { if (s) states.delete(id); continue }
        if (!s) {
          s = newHeldCar(nativeSpeed)
          Object.assign(s,pose) // rendered pose starts at the native pose
          states.set(id,s)
        }
        s.honkCd = Math.max(0,s.honkCd-dt)
        stepHeldCar(s,{dt,nativeSpeed,laggedSpeed:s.laggedSpeed,
          obstacleGap,obstacleSpeed,speedCap:react.speedCap,stopGap})
        if (react.honk && s.honkCd <= 0 && honkCd <= 0) {
          shared.honk?.()
          s.honkCd = 2.6; honkCd = .9
        }
        if (s.lag < .03 && s.hold < .08 &&
            !Number.isFinite(obstacleGap) && react.speedCap === Infinity)
          states.delete(id)
      }
      // Held cars the player has left far behind rejoin their queue
      // unseen rather than lagging across the city.
      for (const [id,s] of states)
        if (Math.hypot(s.x-player.x,s.z-player.z) > 150) states.delete(id)
    }

    // Pose held cars at (time - lag) on their own route, grouped by
    // quantised lag so a queue costs a handful of narrowed samples.
    const held = [...states.keys()].filter(id => states.get(id).lag > .02)
    if (!held.length) return
    const groups = new Map()
    for (const id of held) {
      const key = Math.round(states.get(id).lag*20)/20
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(id)
    }
    const inActive = active ? new Set(active) : null
    for (const [lag,ids] of groups) {
      positions(scratch.out,time-lag,scratch.meters,scratch.speed,
        scratch.motion,player,195,scratch.active,scratch.near)
      const sampled = new Set(scratch.active)
      for (const id of ids) {
        const s = states.get(id)
        if (!sampled.has(id)) continue
        // Residual correction: lag is quantised for grouping, and the
        // uncorrected pose sawtooths (creeps forward at native speed,
        // snaps back each 0.05 s bucket) while stopped. Shifting back
        // along the heading by the residual makes the pose continuous.
        const back = (s.lag-lag)*scratch.speed[id]
        s.x = scratch.out[4*id]-scratch.out[4*id+2]*back
        s.z = scratch.out[4*id+1]-scratch.out[4*id+3]*back
        s.dx = scratch.out[4*id+2]; s.dz = scratch.out[4*id+3]
        s.laggedSpeed = scratch.speed[id]
        s.seen = time
        if (inActive && !inActive.has(id)) continue
        out[4*id] = s.x; out[4*id+1] = s.z
        out[4*id+2] = s.dx; out[4*id+3] = s.dz
        if (meters) meters[id] = scratch.meters[id]-back
        if (speed) speed[id] = s.speed
        if (motion) {
          motion[2*id] = Math.max(scratch.motion[2*id],s.braking ? 1 : 0)
          motion[2*id+1] = scratch.motion[2*id+1]
        }
      }
    }
    // Hold is the chord behind the native pose, for catch-up sizing.
    positions(scratch.out,time,null,scratch.speed,null,player,125,
      scratch.active,scratch.near)
    for (const id of held) {
      const s = states.get(id)
      if (!s || s.seen !== time) continue
      s.hold = Math.hypot(scratch.out[4*id]-s.x,scratch.out[4*id+1]-s.z)
    }
  }
  wrapped.narrow = positions.narrow
  return {positions:wrapped,states}
}

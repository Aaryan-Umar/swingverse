import { Vector3 } from 'three'
import { course as chosen } from './routes/chosen.js'
import { columns } from './routes/columns.js'
import { spheres } from './routes/spheres.js'
import { hud } from './routes/hud.js'
import { footprints } from './routes/minimap.js'
import { snapshot } from './routes/share.js'
import { startOrb, inside as inOrb } from './courses/start.js'

// Leave the course for this long, this far past the next checkpoint, and the run ends.
const strayTime = 3.5, strayRoom = 170, quietTime = 80, fadeTime = 2.6
// A pass this far from a checkpoint's centre, gone by it, is called missed
// (the HUD's note, routes/hud.js, stays up for missedTime). One call per
// checkpoint in that time: swinging back and forth across its plane is one
// miss, not a string of them. No step of flight covers more than missedSpeed
// metres a second (the movement caps far below it), so a longer step is a
// teleport or a warp, and must not read as flying past anything.
const missedRoom = 140, missedTime = 2.5, missedSpeed = 200
// Seconds of play the title card stays, unless the player moves first.
export const titleTime = 4.5

function stored(name) {
  try { return localStorage.getItem(name) } catch { return null }
}
function store(name,value) {
  try { localStorage.setItem(name,value) } catch { /* Private browsing: this page only. */ }
}

// The best splits this browser keeps for the course the page raced, or null.
// With no key, the course of the city the page builds.
export function savedBest(key = keyOf(chosen), length = chosen.rings.length) {
  try {
    const splits = JSON.parse(stored(key))
    if (Array.isArray(splits) && splits.length === length &&
        splits.every((n,i)=>Number.isSafeInteger(n) && n > (splits[i-1] || 0))) return splits
  } catch { /* No record yet. */ }
  return null
}

// A city too big to keep whole (the island) holds only its towers for the
// map: those near the course, so the map's plan stays small.
function around(towers=[],plan,start) {
  const room = 600
  let x0 = start.x, x1 = start.x, z0 = start.z, z1 = start.z
  for (const [x,,z] of plan) { x0 = Math.min(x0,x); x1 = Math.max(x1,x); z0 = Math.min(z0,z); z1 = Math.max(z1,z) }
  return towers.filter(s=>s.x > x0-room && s.x < x1+room && s.z > z0-room && s.z < z1+room)
}

const keyOf = course => 'rook-race-'+course.version

// A city without a course: free roam only, and nothing drawn.
const none = () => ({reset(){},roam(){},retitle(){},step(){},draw(){},painted(){},poll(){},roaming:true,state:'idle',
  active:false,ready:false,mark:0,finished:false,result:null,frame:null,best:null,target:null})

// `own`: a course in the shape of course.js to race in place of the city's,
// such as one a player made (courses/).
export function createRoutes(ctx, own = chosen) {
  if (ctx.course === false) return none()
  const { version, legs, rings:plan, facing, margin, start, north } = own
  const key = keyOf(own)
  const length = plan.length
  // Each checkpoint's point is what the pointer and the camera look at: a
  // ring's centre, the finish roof, or a column's axis at the player's height.
  const course = plan.map(([x,y,z,r,kind='column',top=Infinity],i)=>{
    // Rings stand upright: the way through is level.
    const [nx,nz] = facing(i), ny = 0
    // The way in, from the start or the checkpoint before: a sphere gone
    // by across the plane this points through its centre is missed, as a
    // ring flown by outside its rim is. The last checkpoint is the finish,
    // and is named so where the HUD points at it (routes/hud.js).
    const [px,py,pz] = i ? plan[i-1] : [start.x,start.y,start.z]
    const way = Math.hypot(x-px,y-py,z-pz) || 1
    return {point:new Vector3(x,y,z),x,y,z,r,nx,ny,nz,kind,top,ground:kind === 'ring' || kind === 'sphere' ? -6 : y,
      ux:(x-px)/way,uy:(y-py)/way,uz:(z-pz)/way,label:i === plan.length-1 ? 'Finish' : undefined,
      span:i ? Math.hypot(x-plan[i-1][0],z-plan[i-1][2]) : Math.hypot(x-start.x,z-start.z)}
  })
  // Free roam after a finish: no course at all until a restart.
  // `hint`: the title card is up, from the page's load or a change of
  // course. `named`: the course's name for it, or none for the city's.
  const run = {course,legs,state:'idle',hint:own.titled !== false,named:own.named ?? null,roaming:false}
  // The city's footprints for the map, while its shapes are still here,
  // and where its water is. A city kept whole keeps them for a later course.
  const blocks = ctx.towers ? footprints(around(ctx.towers,plan,start)) : (ctx.footprints ??= footprints(ctx.shapes))
  const water = ctx.waterAt
  const last = new Vector3()
  // The checkpoints are made now, hidden, so their programs build under the
  // loading screen with the city's rather than in the first frame of play.
  const marks = () => course[0].kind === 'sphere' ? spheres(ctx) : columns(ctx)
  let trail = ctx.scene ? marks() : undefined, panel, orb, best, moved = false, away = 0, shown = 0
  let result = null, frame = null, framed = false
  const news = []

  function clear(state='idle') {
    Object.assign(run,{state,mark:0,t:run.t||0,elapsed:0,passed:-Infinity,left:-Infinity,missed:-Infinity,
      missedMark:-1,splits:[],best,record:false,motor:null})
    away = 0
  }

  // A teleport must not read as a flight through whatever lay between.
  // A restart, or the first arrival, makes ready a course again.
  function reset() {
    clear()
    moved = false
    run.roaming = false
  }
  // Free roam after a finish, or once a called-off run has faded: the
  // course is off, and only a reset brings it back. `roaming` is what lets
  // the HUD guide to a picked map waypoint (routes/hud.js), as the corner
  // map already draws it, so a strayed run must land here too.
  function roam() {
    clear()
    run.roaming = true
  }

  // The title card again, as another course gives way to this one.
  function retitle() {
    run.hint = true
    shown = 0
  }

  // Inside the start: the clock waits while the player is, and runs from
  // the moment they leave it, the same for the cities' courses and a
  // player's. The cities' start on a summit roof: within its edge and not
  // dropped below it, so hopping or turning on the spot stays on it. A
  // player's course starts in an orb (courses/course.js): inside while the
  // body's middle, a metre over its feet, is within the orb.
  const inside = p=>start.orb ? inOrb(start,p)
    : Math.hypot(p.x-start.x,p.z-start.z) < start.r && p.y > start.y-8

  // Gone by the checkpoint `off` metres from its centre, in a step of
  // `step` metres over `dt`: say so at once, so the turn back starts now.
  function missed(off,step,dt) {
    if (off >= missedRoom || step > dt*missedSpeed || run.state !== 'run') return
    if (run.missedMark === run.mark && run.t-run.missed < missedTime) return
    run.missed = run.t
    run.missedMark = run.mark
    news.push({type:'missed'})
  }

  // Where along this step, from 0 to 1, the body passed the checkpoint,
  // or -1. A ring is flown through: across its plane, inside its rim and a
  // little grace. A column is entered at any height, seen from above; a low
  // one only beneath the deck or track it stops under. The finish is a
  // landing on its roof.
  function passing(ring,p,motor,dt) {
    if (ring.kind === 'sphere') {
      // A sphere is entered from any side: the nearest the body's middle
      // came to its centre along this step, within its shell and a little grace.
      const ax = last.x-ring.x, ay = last.y+1-ring.y, az = last.z-ring.z
      const dx = p.x-last.x, dy = p.y-last.y, dz = p.z-last.z
      const d2 = dx*dx+dy*dy+dz*dz
      const s = d2 ? Math.max(0,Math.min(1,-(ax*dx+ay*dy+az*dz)/d2)) : 1
      if (Math.hypot(ax+dx*s,ay+dy*s,az+dz*s) <= ring.r+margin) return s
      // Not entered, but gone by it: across the plane the way in points
      // through its centre, either way, as a ring is flown by. This is
      // every course there is: the cities' checkpoints and a player's
      // orbs are all spheres, so without it no miss was ever called.
      const a = ax*ring.ux+ay*ring.uy+az*ring.uz
      const b = a+dx*ring.ux+dy*ring.uy+dz*ring.uz
      if (a !== b && a*b <= 0) {
        const at = a/(a-b)
        missed(Math.hypot(ax+dx*at,ay+dy*at,az+dz*at),Math.sqrt(d2),dt)
      }
      return -1
    }
    if (ring.kind === 'ring') {
      // The body's middle is a metre above its feet.
      const a = (last.x-ring.x)*ring.nx+(last.y+1-ring.y)*ring.ny+(last.z-ring.z)*ring.nz
      const b = (p.x-ring.x)*ring.nx+(p.y+1-ring.y)*ring.ny+(p.z-ring.z)*ring.nz
      if (a === b || a*b > 0) return -1
      const s = a/(a-b)
      const x = last.x+(p.x-last.x)*s-ring.x, z = last.z+(p.z-last.z)*s-ring.z
      const y = last.y+(p.y-last.y)*s+1-ring.y
      const off = Math.hypot(x,y,z)
      if (off <= ring.r+margin) {
        // Taken through the middle feeds the flow of the swing.
        ctx.actor?.pace?.reward(1-Math.min(1,off/ring.r))
        return s
      }
      // Through the ring's plane but outside it. Either way through counts.
      missed(off,Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z),dt)
      return -1
    }
    if (ring.kind === 'finish') {
      const mode = motor.action.mode
      return (mode === 'ground' || mode === 'land') && Math.abs(p.y-ring.y) < 4 &&
        Math.hypot(p.x-ring.x,p.z-ring.z) <= ring.r+margin ? 1 : -1
    }
    const s = crossing(ring,p)
    return s >= 0 && ring.kind === 'low' && p.y > ring.top ? -1 : s
  }

  function crossing(ring,p) {
    const reach = ring.r+margin
    const ax = last.x-ring.x, az = last.z-ring.z
    const dx = p.x-last.x, dz = p.z-last.z
    const a = dx*dx+dz*dz, b = ax*dx+az*dz, c = ax*ax+az*az-reach*reach
    if (c <= 0) return 0
    if (b >= 0 || !a) return -1
    const disc = b*b-a*c
    return disc < 0 ? -1 : (-b-Math.sqrt(disc))/a
  }

  function finish() {
    const previous = best
    run.state = 'done'
    run.record = !previous || run.splits.at(-1) < previous.at(-1)
    if (run.record) {
      best = run.splits.slice()
      store(key,JSON.stringify(best))
    }
    result = {version,time:run.splits.at(-1),splits:run.splits.slice(),previous,record:run.record}
    framed = false
    news.push({type:'finish'})
  }

  function step(t,dt,motor,input) {
    if (dt <= 0) return
    const p = motor.position
    run.t = t
    run.motor = motor
    // The first move of the page's play takes the title card away.
    if (run.hint && input && (input.x || input.y || input.jump || input.grip || input.dive)) run.hint = false
    if (run.roaming) return last.copy(p)
    if (!moved) {
      last.copy(p)
      moved = true
      // Arriving in the start, by any way, makes ready a run: the first
      // checkpoint lights and the clock waits for you to leave it.
      if (inside(p)) {
        best ??= savedBest(key,length)
        clear('ready')
        run.passed = t
      }
      return
    }
    if (run.state === 'left' && t-run.left > fadeTime) roam()
    if (run.state === 'ready' && !inside(p)) {
      clear('run')
      run.passed = t
      news.push({type:'start'})
    }
    if (run.state === 'run') {
      run.elapsed += dt
      const ring = course[run.mark]
      const s = passing(ring,p,motor,dt)
      if (s >= 0 && s <= 1) {
        run.splits.push(Math.max((run.splits.at(-1)||0)+1,Math.round((run.elapsed-dt*(1-s))*100)))
        run.passed = t
        run.mark++
        away = 0
        ctx.flourish?.('burst',p,run.mark === length ? 1.3 : .8)
        news.push({type:'pass',index:run.mark-1,last:run.mark === length,split:run.splits.at(-1)})
        if (run.mark === length) finish()
      } else {
        // Chasing a missed column is part of the race. Leaving the course is not.
        const far = Math.hypot(p.x-ring.x,p.z-ring.z) > ring.span+strayRoom
        away = far ? away+dt : 0
        if (away > strayTime || t-run.passed > quietTime) {
          run.state = 'left'
          run.left = t
          news.push({type:'left',strayed:away > strayTime,elapsed:run.elapsed})
        }
      }
    }
    last.copy(p)
    // The pointer and the camera look across at a column, never up or down it.
    for (const ring of course)
      if (ring.kind === 'column' || ring.kind === 'low') ring.point.y = Math.min(ring.top-2,Math.max(ring.ground+2,p.y+1))
  }

  function draw(camera,{hide:hidden}={}) {
    if (hidden) {
      trail?.hide()
      panel?.hide()
      orb?.show(null)
      return
    }
    trail ??= marks()
    panel ??= hud(blocks,water,north)
    trail.draw(camera,run)
    // A player's start orb, in gold, from outside it (courses/start.js),
    // once the body has been placed. The cities' summit roofs need no mark.
    if (start.orb) {
      orb ??= startOrb(ctx)
      orb.show(moved ? start : null,last)
    }
    // Paused, the map and the clock stay where they were under the card;
    // the title card and the pointer give way to it (routes/hud.js).
    panel.draw(camera,run,ctx.others)
  }

  // After each painted frame. Keep the picture of the finish for the share
  // card, and time the title card while it is up.
  function painted(dt,canvas) {
    if (run.state === 'done' && !framed && run.t-run.passed > .2) {
      framed = true
      try { frame = snapshot(canvas,frame) } catch { frame = null }
    }
    // The title card: the course's name and the line under it, on every load,
    // for a few seconds of play or until the first move.
    if (run.hint && (shown += dt) >= titleTime) run.hint = false
  }

  const poll = ()=>news.shift()

  // What the big map draws, made when it first opens: every footprint of
  // the city (on the island every tower, where the corner map keeps those
  // near the course), the water, north and the course. `land`, on the
  // island: its outline and parks, fetched then.
  let charted = null
  const chart = ()=>charted ??= {blocks:ctx.towers ? footprints(ctx.towers) : blocks,water,north,start,course,
    land:ctx.basemap ?? null}

  reset()
  // A course a player made is let go of when done with: its spheres and
  // its panel leave the page.
  function dispose() {
    trail?.dispose?.()
    panel?.dispose?.()
    orb?.dispose()
    trail = panel = orb = null
  }

  return {reset,roam,retitle,step,draw,painted,poll,dispose,chart,
    // The start and the checkpoints, for the big map to draw.
    way:{start,course},
    get roaming(){return run.roaming},
    get titled(){return run.hint},
    get state(){return run.state},
    get active(){return run.state === 'run' || run.state === 'done'},
    get ready(){return run.state === 'ready'},
    get mark(){return run.mark},
    // The run's own clock, in seconds: game time since the roof was left.
    get elapsed(){return run.elapsed},
    get finished(){return run.state === 'done'},
    get result(){return result},
    get frame(){return framed ? frame : null},
    get best(){return best ??= savedBest(key,length)},
    // The point on the next column's axis at the player's height, while a
    // run is on. The same vector every frame; read only.
    get target(){return (run.state === 'run' || run.state === 'ready') && course[run.mark] ? course[run.mark].point : null}}
}

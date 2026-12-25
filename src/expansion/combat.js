import * as T from 'three'
import {makeFigure,poseFigure,figureSpec,seededRolls} from './npc-figure.js'
import {STREET_Y,gaitRate} from './streetlife.js'
import {setDynamicMapPlace} from '../map-places.js'

// Spider-Man PS5-inspired free-roam combat, quality first: a small set
// of attacks, each with anticipation / strike / recovery, input
// buffering, soft lock-on, hit-stop, knockback, launched juggles,
// web-shots, a web-strike zip, perfect-dodge slow-mo and a finisher.
// Pure timing/targeting helpers are exported for unit tests; the
// visual half reuses the realistic NPC figure for enemies and drives
// the player through action.combat, which anim-overlay.js poses on
// the shared skeleton (so first-person hands and third person agree).
//
// Crimes are places, not ambushes: a gang gathers at street level
// ahead of the player, marked by a beacon, a minimap/atlas pin and a
// HUD bearing arrow, and only turns on the player who closes in or
// starts the fight. Camera shake/kick are applied in frame(), after
// the lens has placed the camera -- applied in before() they were
// overwritten by lens.update and never seen.
//
// Iteration 2 (PS5 encounters): five enemy kinds with distinct
// silhouettes, weapons and answers -- brawler (fast jab/hook), bat
// (long overhead, wide arc), gunner (keeps its band, laser aim tell),
// shield (blocks frontal light attacks; web-yank, sweep, launcher or
// hit from behind), brute (armours through light hits, overhead slam,
// telegraphed charge). Readable tells: every windup is >= .45s with a
// coloured ! (yellow normal, red heavy), a shrinking ground ring on
// the strike clock and a pitch cue. Poise: light hits flinch armoured
// kinds, poise break launches/knocks down, knockback carries spin and
// tilt into a ground slide, bounce, knockdown and get-up. Group AI:
// ring slots around the player (front pair, flankers, back), attack
// tokens (two melee + one gunner at once), gunners hold 9-16m.
// Crimes come in types with waves; reinforcements run in, each wave
// and the stop pay focus, and focus also heals (crouch + heavy).
// Enemy poses are procedural by default; in Dev Anim lab=SupaVoxel
// poseFigure swaps in the Mesh2Motion clips (hook/finisher/knockback/
// hit/death/shoot) where they read better (npc-figure.js).
//
// Iteration 3 (player expression): throw the street at them (crates,
// cans, barrels, cones, manhole covers gathered at the crime) or grab
// a webbed/staggered enemy and throw *them* into the group (I); web
// gadgets -- impact web burst (O) and a planted trip-web line (X+O),
// both on regenerating charges; graded perfect dodge (late = longer
// slow-mo, counter window, style); air variety (spin in the chain,
// heavy uppercut, crouch meteor); wall kick / ceiling drop strikes
// that web-yank the target up to the boot; and a style score that
// rewards move variety over repetition, ranked D..SSS in the HUD.
// Sound is layered (thock + noise + whoosh, stereo by bearing) and
// the camera kick/hitmark/shockwaves are shared FP and TP.
//
// Progression (progression.js): stopping a crime pays XP scaled by
// crime type and the style rank earned in it (onCrimeStopped), and
// gadget charges/radius/regen come from the player's level through
// the `gadgets` provider, falling back to the base GADGETS table.
//
// Iteration 4 (polish/balance/access): touch gets its own Dodge, Web,
// Throw, Impact and Trip buttons (overlay.js); balance tuned from
// bot+sim runs (scripts/combat-check.mjs --balance): enemies press
// harder (shorter cooldowns, heavier heavies), focus is scarcer so
// finisher-vs-heal is a choice, brute/shield soak less, gadgets
// recharge faster, top style ranks sit higher. A first-crime
// tutorial walks approach -> attack -> dodge -> web -> throw ->
// gadget -> focus in the player's own device labels, once. Reduced
// camera shake (Controls page, seeded from prefers-reduced-motion)
// softens shake/kick/roll and the sense flash; heavy tells carry a
// double-! so they read without colour; first person gets a larger
// HUD plate, tells, bars and hitmark.
//
// Iteration 6 (timing review, docs/combat-timing.md): the web-strike
// hit resolves on arrival at the target, not on a fixed clock that
// whiffed past ~11 m; finisher/ground-pound carry a commitment window
// before a buffered press may cancel recovery; the input buffer is
// .38 s (was .6, which queued presses made before the strike); focus
// heal is reachable on every device by holding Web (crouch + heavy
// still works on keyboard); enemy stride phase is speed-matched
// (gaitRate) instead of a fixed 7 rad/s that skated at chase speed
// and scurried while milling.
//
// Iteration 7 (core set, Nathan: combat unsatisfying, too many
// attacks): the reachable set is cut to a small core -- 3-hit combo
// (jab/cross/hook), launcher, air combo + slam, web-shot, web-strike
// gap-closer, dodge-counter and finisher. Throws, gadgets, sweep,
// spin, yank, wall/ceiling and the rest stay in the tables below for
// save/API compatibility but no input, HUD line, tutorial step or
// guide row reaches them. Every core press carries root motion: a
// recoil-then-surge step-in (attack.step) even point-blank or on a
// whiff, plus pose twist/lean/dip for anim-overlay, so a press moves
// the whole body, not just an arm. Thugs spawn as hero figures
// (npc-figure spec.hero: hi-res face, skin sheen, gear, varied kit).
//
// Iteration 5 (targeting/leash): soft lock reads the *camera* aim
// (lens yaw, supplied by play.js) in both views, not the body yaw --
// the motor turns the body toward movement intent, so strafing in
// first person (or holding a direction in third) rotated attacks
// away from the crosshair between press and hit frame and the QA
// bot landed 0 kills chasing a crime across the map. The lock is
// sticky through a combo, attacks steer/lunge onto it through the
// windup, and a locked target inside reach is hit even at the arc's
// edge. Enemies are leashed to the crime area: slots clamp to the
// leash circle, reinforcements run in from inside it, and a player
// who leaves the turf is let go -- the gang returns home instead of
// hunting the city.

export const ATTACKS = {
  // Core set (reachable): step = root-motion step-in metres,
  // twist = signed body-yaw swing (rad, x pose side), dip = hip drop.
  jab:        {dur:.40,hit:.15,dmg:11,range:2.35,arc:1.25,knock:3.2,launch:0,  lunge:7.5,stop:.055,shake:.26,next:'cross',step:.55,twist:.5,dip:.05,core:true},
  cross:      {dur:.44,hit:.17,dmg:13,range:2.4, arc:1.2, knock:3.8,launch:0,  lunge:7,  stop:.065,shake:.32,next:'hook', step:.65,twist:.72,dip:.07,core:true},
  hook:       {dur:.58,hit:.24,dmg:20,range:2.55,arc:2.3, knock:8,  launch:0,lunge:6.5,stop:.09, shake:.5, next:'jab',  step:.8, twist:1.05,dip:.11,core:true,chain:.4},
  launcher:   {dur:.62,hit:.26,dmg:18,range:2.45,arc:1.35,knock:2.5,launch:9.5,lunge:6,  stop:.085,shake:.48,next:'airJab',step:.7,twist:.55,dip:.16,core:true},
  airJab:     {dur:.36,hit:.14,dmg:11,range:2.35,arc:1.35,knock:1.8,launch:1.4,lunge:3.5,stop:.05, shake:.2, next:'airCross',step:.3,twist:.5,dip:.02,core:true},
  airCross:   {dur:.40,hit:.16,dmg:13,range:2.4, arc:1.35,knock:2.4,launch:1.6,lunge:3.5,stop:.055,shake:.26,next:'airKick',step:.35,twist:.7,dip:.03,core:true},
  airKick:    {dur:.56,hit:.24,dmg:19,range:2.6, arc:1.8, knock:7,  launch:-2, lunge:4,  stop:.08, shake:.46,next:'airJab',step:.45,twist:.95,dip:.05,core:true},
  counter:    {dur:.56,hit:.20,dmg:26,range:2.7, arc:1.7, knock:11, launch:6,  lunge:12, stop:.12, shake:.65,next:'jab',  step:1.1,twist:1.25,dip:.1,core:true},
  finisher:   {dur:.95,hit:.42,dmg:999,range:2.8,arc:1.9, knock:13, launch:8,  lunge:8,  stop:.16, shake:.8, next:'jab',  step:1,  twist:1.1,dip:.18,core:true,chain:.72},
  webStrike:  {dur:.60,hit:.34,dmg:16,range:2.5, arc:1.45,knock:6.5,launch:3,  lunge:0,  stop:.085,shake:.48,next:'jab',  step:0,  twist:.6,dip:.04,core:true},
  groundPound:{dur:.72,hit:.42,dmg:24,range:4.4, arc:6.3, knock:10, launch:5,  lunge:0,  stop:.13, shake:.75,next:'jab',  step:0,  twist:.3,dip:.2,core:true,chain:.6},
  // Legacy moves: kept in the table (timing/API compatibility) but
  // unreachable -- chooseAttack never returns them and no input,
  // HUD or guide surface names them. Do not re-wire without cutting
  // something else; quality over count is the standing direction.
  roundhouse: {dur:.58,hit:.27,dmg:19,range:2.5, arc:2.2, knock:7.5,launch:2.5,lunge:4.5,stop:.085,shake:.45,next:'jab'},
  sweep:      {dur:.5, hit:.22,dmg:13,range:2.6, arc:2.6, knock:3.5,launch:1.6,lunge:3.5,stop:.06, shake:.32,next:'jab'},
  airSpin:    {dur:.52,hit:.24,dmg:15,range:2.7, arc:6.3, knock:5,  launch:2.5,lunge:2,  stop:.065,shake:.36,next:'airKick'},
  airUpper:   {dur:.5, hit:.22,dmg:16,range:2.4, arc:1.6, knock:2,  launch:9,  lunge:3,  stop:.07, shake:.4, next:'airJab'},
  meteor:     {dur:.5, hit:.2, dmg:19,range:2.5, arc:1.8, knock:4,  launch:-9, lunge:6,  stop:.08, shake:.48,next:'jab'},
  wallKick:   {dur:.58,hit:.28,dmg:22,range:3.4, arc:1.8, knock:10, launch:4,  lunge:0,  stop:.09, shake:.55,next:'airJab'},
  ceilingDrop:{dur:.66,hit:.34,dmg:24,range:3.6, arc:2.2, knock:8,  launch:3,  lunge:0,  stop:.1,  shake:.6, next:'jab'},
  propThrow:  {dur:.62,hit:.3, dmg:26,range:3,   arc:2,   knock:9,  launch:3.5,lunge:0,  stop:.08, shake:.5, next:'jab'},
  enemyThrow: {dur:.66,hit:.32,dmg:20,range:3,   arc:2,   knock:9,  launch:3,  lunge:0,  stop:.08, shake:.5, next:'jab'},
  impactWeb:  {dur:.44,hit:.18,dmg:14,range:4.6, arc:6.3, knock:6,  launch:2,  lunge:0,  stop:.06, shake:.4, next:'jab'},
  tripWeb:    {dur:.5, hit:.22,dmg:10,range:2.4, arc:6.3, knock:3,  launch:1,  lunge:0,  stop:.05, shake:.3, next:'jab'},
  flyingKick: {dur:.62,hit:.3, dmg:20,range:2.6, arc:1.2, knock:8.5,launch:3,  lunge:11, stop:.09, shake:.5, next:'jab'},
  diveKick:   {dur:.55,hit:.24,dmg:18,range:2.5, arc:1.4, knock:6,  launch:-2, lunge:8,  stop:.08, shake:.45,next:'jab'},
  webYank:    {dur:.46,hit:.22,dmg:15,range:3.2, arc:1.6, knock:-7, launch:3,  lunge:0,  stop:.07, shake:.4, next:'jab'},
}
export const CORE_ATTACKS = Object.keys(ATTACKS).filter(n=>ATTACKS[n].core)
export const COMBO = ['jab','cross','hook']
export const AIR_COMBO = ['airJab','airCross','airKick']

// Enemy kinds: stats, movement band, poise and mass (knockback
// resistance). reach is where they may start a windup; ring is the
// slot radius they hold around the player while waiting their turn.
export const ENEMY_KINDS = {
  brawler:{hp:75, speed:4.7,reach:2.05,ring:2.7,poise:30, mass:1,  webNeed:1},
  bat:    {hp:88, speed:4.4,reach:2.6, ring:3.1,poise:40, mass:.95,webNeed:1.1},
  gunner: {hp:55, speed:3.9,reach:16,  ring:12, poise:22, mass:.9, webNeed:1},
  shield: {hp:110,speed:3.5,reach:2.15,ring:2.9,poise:75, mass:.55,webNeed:1.8},
  brute:  {hp:165,speed:3.3,reach:2.5, ring:3.4,poise:115,mass:.35,webNeed:2.3},
}
// Enemy attacks: windup is the tell (never under .45s), then the
// strike resolves in an arc; recover is the punish window. heavy
// attacks get the red tell and cannot be interrupted by light hits
// on armoured kinds. pose is the poseFigure mode (SupaVoxel clip in
// Dev), pitch the audio tell.
export const ENEMY_ATTACKS = {
  jab:    {windup:.46,recover:.55,dmg:8, reach:2.9,arc:1.5,pose:'punch',     heavy:false,pitch:520},
  hook:   {windup:.58,recover:.7, dmg:11,reach:3.0,arc:2.1,pose:'hookPunch', heavy:false,pitch:440},
  bat:    {windup:.7, recover:.95,dmg:13,reach:3.5,arc:2.4,pose:'batSwing',  heavy:true, pitch:330},
  shot:   {windup:.82,recover:.95,dmg:9, reach:27, arc:0,  pose:'shoot',     heavy:true, pitch:880},
  bash:   {windup:.6, recover:.8, dmg:12,reach:3.1,arc:1.7,pose:'shieldBash',heavy:false,pitch:390},
  slam:   {windup:.78,recover:1.25,dmg:17,reach:3.6,arc:6.3,pose:'bruteSlam',heavy:true, pitch:240},
  charge: {windup:.72,recover:1.2,dmg:15,reach:12, arc:1.2,pose:'charge',   heavy:true, pitch:200},
}
export const kindAttack = (kind,roll=0) =>
  kind==='brawler' ? (roll<.45?'hook':'jab')
  : kind==='bat' ? 'bat' : kind==='gunner' ? 'shot'
  : kind==='shield' ? 'bash' : 'slam'
// Player attacks that break a shield guard / armour poise properly.
export const GUARD_BREAKERS = ['launcher','finisher','groundPound',
  'counter','hook','airKick','webStrike']
// Crime types: wave compositions and the focus paid for stopping it.
// Later waves run in from the street; nobody spawns on top of you.
export const CRIMES = {
  mugging: {name:'Mugging',   reward:25,
    waves:[['brawler','brawler','bat'],['brawler','gunner']]},
  robbery: {name:'Robbery',   reward:40,
    waves:[['brawler','bat','gunner','shield'],['brawler','bat','gunner']]},
  armsDeal:{name:'Arms deal', reward:60,
    waves:[['bat','gunner','shield','brute'],['brawler','gunner','bat']]},
  hideout: {name:'Gang hideout',reward:85,
    waves:[['brawler','brawler','bat','gunner'],
           ['bat','shield','gunner','brawler'],
           ['brute','gunner','bat']]},
}
export const crimeKeys = Object.keys(CRIMES)
// Ring slots around the player, relative to player facing: front
// pair first, then flankers, then the back -- so a group surrounds
// instead of queueing, and back attacks are the flankers' job.
export const SLOT_ANGLES = [-.55,.55,-1.55,1.55,2.7,-2.7,Math.PI]
// Greedy slot assignment by current angle (no crossing paths):
// melee kinds take ring slots, gunners take a wide slot of their own.
export function assignSlots(enemies,p,yaw) {
  const melee = enemies.filter(e=>e.hp>0&&e.kind!=='gunner'&&
    !['down','launched','knockdown','getup','webbed','grabbed','thrown'].includes(e.state))
  const taken = new Set()
  const sorted = [...melee].sort((a,b)=>
    Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))
  for (const e of sorted) {
    let rel = Math.atan2(e.x-p.x,e.z-p.z)-yaw
    while (rel>Math.PI) rel-=Math.PI*2
    while (rel<-Math.PI) rel+=Math.PI*2
    let best=-1,bestCost=Infinity
    SLOT_ANGLES.forEach((ang,i)=>{
      if (taken.has(i)) return
      let d=Math.abs(ang-rel); if (d>Math.PI) d=Math.PI*2-d
      const cost=d+(i>3?.35:0) // prefer front/flank over the back
      if (cost<bestCost){bestCost=cost;best=i}
    })
    taken.add(best); e.slot=SLOT_ANGLES[best]; e.slotIndex=best
  }
  for (const e of enemies) if (e.kind==='gunner') {
    let rel = Math.atan2(e.x-p.x,e.z-p.z)-yaw
    while (rel>Math.PI) rel-=Math.PI*2
    while (rel<-Math.PI) rel+=Math.PI*2
    e.slot = Math.max(-2.4,Math.min(2.4,rel)) // hold their side
  }
  return enemies
}
// A shield blocks frontal light attacks while it is up (not while
// staggered/launched/webbed/down). Behind, airborne and guard
// breakers get through -- that is the answer the HUD teaches.
export function shieldBlocks(e,p,attackName) {
  if (e.kind!=='shield' || GUARD_BREAKERS.includes(attackName)) return false
  if (['stagger','launched','knockdown','getup','webbed','down','flinch']
      .includes(e.state) || e.webbed>=ENEMY_KINDS.shield.webNeed) return false
  const dx=p.x-e.x,dz=p.z-e.z,d=Math.hypot(dx,dz)||1
  return (dx*Math.sin(e.yaw)+dz*Math.cos(e.yaw))/d > .45
}
export const poiseDamage = (attackName,dmg) =>
  dmg*(GUARD_BREAKERS.includes(attackName)?1.7:1)

// Pose envelope: anticipation winds up, strike snaps to 1 at the hit
// moment and holds a beat, recovery eases out back to guard.
export function poseEnvelope(attack,u) {
  const a = ATTACKS[attack]
  if (!a) return {wind:0,strike:0,recover:0,twist:0,lean:0,dip:0,reach:0}
  const hitU = a.hit/a.dur, tw=a.twist??.45, dip=a.dip??.05
  // twist: coil against the strike in anticipation, unwind through
  // it past neutral, settle back in recovery. lean/dip load the
  // hips in the windup and drive forward/up through the strike.
  if (u < hitU) { const k = u/hitU, w=Math.sin(k*Math.PI*.5)
    return {wind:w,strike:k*k*k,recover:0,
      twist:-tw*.55*w+tw*k*k*k, lean:-.12*w+.3*k*k*k,
      dip:dip*w, reach:k*k*k} }
  const k = (u-hitU)/(1-hitU)
  const hold = k < .16 ? 1 : 1-Math.pow((k-.16)/.84,1.6)
  const st=Math.max(0,hold)
  return {wind:0,strike:st,recover:k,twist:tw*st,lean:.3*st,
    dip:dip*(1-st)*.6,reach:st}
}
// Root-motion step profile: cumulative fraction of attack.step the
// body has travelled by `age`. A short recoil loads the step, then
// the surge lands the whole step by just after the hit frame --
// anticipation you can see in the feet, not a slide from frame one.
export function stepProfile(attack,age) {
  const a=ATTACKS[attack]; if (!a?.step) return 0
  const t=age/(a.hit+.05)
  if (t<=0) return 0
  if (t<.38) return -.14*Math.sin(t/.38*Math.PI*.5) // recoil/load
  const k=Math.min(1,(t-.38)/.62)
  return -.14+1.14*(1-Math.pow(1-k,3)) // surge, ease-out into contact
}
export const attackPhase = (attack,age) => {
  const a = ATTACKS[attack]; if (!a) return 'done'
  return age < a.hit ? 'windup' : age < a.hit+.09 ? 'strike' : age < a.dur ? 'recover' : 'done'
}
// A buffered press may cancel recovery only once the strike has
// landed and its hit-stop has played out; cancelling on the hit
// frame truncated the pose and froze the next windup instead.
// Heavy commitments (finisher, ground pound) name a later `chain`
// moment: the recovery is part of the move's cost, not a free cancel.
export const chainAt = attack => {
  const a = ATTACKS[attack]
  return a ? (a.chain ?? a.hit+.06) : Infinity
}
export const canChain = (attack,age,hitStop=0) => {
  const a = ATTACKS[attack]
  return !!a && hitStop <= 0 && age >= chainAt(attack) && age < a.dur
}
// Web-strike travel: the zip closes at ~22 m/s, so the hit lands on
// arrival (inside magnetism reach) or not at all by the timeout --
// a fixed .34 s hit frame whiffed every strike started past ~11 m
// even though the press is offered out to 17 m.
export const WEB_STRIKE = {speed:22,reach:3.6,timeout:.78}
export const webStrikeArrived = (age,dist) =>
  age >= WEB_STRIKE.timeout || (age >= .1 && dist <= WEB_STRIKE.reach)
// Which attack a press means, from context alone (unit-tested):
// counter window first, heavy is finisher/launcher/yank/pound by
// range and height, attack is sweep/flying kick/web-yank/web-strike
// or the combo opener. Null means the press does nothing (mid-swing
// with nobody to zip to).
export function chooseAttack(c) {
  // Core set only (iteration 7): counter, launcher/finisher/slam on
  // heavy, web-strike gap-closer, air combo, ground 3-hit combo.
  // Crouch/sprint/wall no longer select special moves -- the same
  // press always means the same quality move.
  if (c.counterWindow && c.buffered === 'attack') return 'counter'
  if (c.mode === 'wall')
    return c.targetDist != null && c.targetDist < 17 ? 'webStrike' : null
  if (c.buffered === 'heavy') {
    if (c.mode === 'swing')
      return c.targetDist != null && c.targetDist < 18 ? 'webStrike' : null
    if (!c.grounded)
      return c.vy < -2 || c.height > 4.5 ? 'groundPound' : 'launcher'
    if (c.focus >= 100 && c.targetDist != null && c.targetDist < 5.5)
      return 'finisher'
    return 'launcher'
  }
  if (c.mode === 'swing')
    return c.targetDist != null && c.targetDist < 18 ? 'webStrike' : null
  if (!c.grounded) return c.vy < -8 ? 'groundPound' : 'airJab'
  if (c.targetDist != null && c.targetDist > 3.4 && c.targetDist < 17)
    return 'webStrike'
  return 'jab'
}
// Where a crime gathers: street level, ahead of the player and
// offset to one side, close enough to reach and far enough to be a
// place. roll is 0..1 (distance and side from the same roll, so a
// caller can try several rolls and keep the first clear spot).
export function crimeSpot(p,yaw,roll=.5) {
  const dist = 30+roll*16, angle = yaw+(roll-.5)*.85
  return {x:p.x+Math.sin(angle)*dist,y:STREET_Y+.15,z:p.z+Math.cos(angle)*dist,dist}
}
// Signed angle from the camera's facing to a target, for the HUD
// arrow: 0 ahead, positive to the player's right.
export function relativeBearing(camYaw,from,to) {
  let d = Math.atan2(to.x-from.x,to.z-from.z)-camYaw
  while (d > Math.PI) d -= Math.PI*2
  while (d < -Math.PI) d += Math.PI*2
  return -d
}
// Soft lock-on: the living enemy the player is *looking at*, inside
// range and the aim cone, preferring centred over merely near. The
// yaw is the camera aim in body convention (forward = sin/cos), so
// first person locks what the crosshair covers and third person
// locks what the camera faces -- never where the feet happen to
// point. Close enemies (<3.4m) lock from any side so a brawl that
// circles behind the lens still answers the attack button; beyond
// that, first person takes a tighter cone than third (the crosshair
// is the promise). `sticky` is the current lock: it wins ties by a
// margin so a combo does not flicker between two bodies.
export function pickTarget(enemies,p,yaw,maxRange=16,opts={}) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw)
  const cone = opts.firstPerson ? 1.25 : 1.75 // half-angle, radians
  let best = null, bestScore = Infinity
  for (const e of enemies) {
    if (e.hp <= 0 || e.state === 'down' || e.state === 'grabbed') continue
    const dx = e.x-p.x, dz = e.z-p.z, dy = Math.abs(e.y-p.y)
    const dist = Math.hypot(dx,dz)
    if (dist > maxRange || dy > 7) continue
    const dot = dist > .01 ? (dx*fx+dz*fz)/dist : 1
    const angle = Math.acos(Math.max(-1,Math.min(1,dot)))
    if (dist > 3.4 && angle > cone) continue
      // Prefer the enemy winding up (counterplay) and finishable ones.
    const score = dist*(.62+angle*1.05)+dy*.8
      -(e.state==='windup'?2.2:0)-(e.hp<22?1.2:0)
      -(opts.sticky&&e===opts.sticky?3.2:0)
    if (score < bestScore) { bestScore = score; best = e }
  }
  return best
}
// The crime-area leash: ring slots and chase targets clamp to the
// soft circle around the crime centre, nobody fights from beyond
// the hard circle, and a player past `release` from the centre is
// let go (deaggro, gang walks home). Metres.
export const LEASH = {soft:30, hard:40, release:48}
export function clampToLeash(x,z,centre,radius=LEASH.soft) {
  const dx=x-centre.x, dz=z-centre.z, d=Math.hypot(dx,dz)
  if (d<=radius||d<.01) return {x,z}
  return {x:centre.x+dx/d*radius, z:centre.z+dz/d*radius}
}
// Lens yaw (camera forward -sin/-cos) to body-convention aim yaw.
export const lensAimYaw = lensYaw => lensYaw+Math.PI
export const inHitArc = (attack,p,yaw,e) => {
  const a = ATTACKS[attack]; if (!a) return false
  const dx = e.x-p.x, dz = e.z-p.z, dist = Math.hypot(dx,dz)
  if (dist > a.range || Math.abs(e.y-p.y) > 2.6) return false
  if (dist < .7) return true
  const dot = (dx*Math.sin(yaw)+dz*Math.cos(yaw))/dist
  return Math.acos(Math.max(-1,Math.min(1,dot))) <= a.arc/2
}
// Webbed enemies take half again as much: web first, then strike.
// 'baton' is the old name for the bat kind, kept for saved callers.
export const enemyDamage = (kind,base,webbed=false) =>
  Math.round(base*({brawler:1,bat:1.05,baton:1.15,shield:.85,brute:.62,
    gunner:.9}[kind] ?? 1)*(webbed?1.5:1))

// ---- Iteration 3: style, dodge grades, throws, gadgets ----
// Style rewards expression: a move's base points scale with how many
// *different* moves are in the recent window and decay hard on
// repeats, so jab-spam ranks D and a varied string climbs to SSS.
export const MOVE_NAMES = {
  jab:'JAB',cross:'CROSS',hook:'HOOK',roundhouse:'ROUNDHOUSE',
  sweep:'SWEEP',launcher:'LAUNCHER',airJab:'AIR JAB',airCross:'AIR CROSS',
  airSpin:'AIR SPIN',airKick:'AIR KICK',airUpper:'AIR UPPERCUT',
  meteor:'METEOR',wallKick:'WALL KICK',ceilingDrop:'CEILING DROP',
  flyingKick:'FLYING KICK',diveKick:'DIVE KICK',counter:'COUNTER',
  finisher:'FINISHER',webStrike:'WEB-STRIKE',groundPound:'GROUND POUND',
  webYank:'WEB-YANK',webShot:'WEB-SHOT',propThrow:'PROP THROW',
  enemyThrow:'ENEMY THROW',impactWeb:'IMPACT WEB',tripWeb:'TRIP WEB',
  perfectDodge:'PERFECT DODGE',
}
const STYLE_BASE = {jab:45,cross:55,hook:95,roundhouse:80,sweep:60,
  launcher:105,airJab:50,airCross:60,airSpin:85,airKick:110,airUpper:85,
  meteor:110,wallKick:130,ceilingDrop:140,flyingKick:90,diveKick:90,
  counter:190,finisher:280,webStrike:110,groundPound:160,webYank:90,
  webShot:35,propThrow:150,enemyThrow:180,impactWeb:110,tripWeb:120,
  perfectDodge:160}
export const STYLE_RANKS = [[0,'D'],[300,'C'],[750,'B'],[1400,'A'],
  [2400,'S'],[3600,'SS'],[5200,'SSS']]
export const styleRank = score => {
  let rank='D'
  for (const [at,name] of STYLE_RANKS) if (score>=at) rank=name
  return rank
}
export const stylePoints = (name,{variety=1,repeat=0,combo=0}={}) =>
  Math.round((STYLE_BASE[name]??40)*(1+Math.min(variety,8)*.09)*
    Math.pow(.55,repeat)+Math.min(combo,25))
// Dodge grading by time left on the enemy's strike clock: dodge at
// the last moment for the long slow-mo, early for a short one.
export function dodgeGrade(toStrike,dist,kind='brawler') {
  if (dist>(kind==='gunner'?20:6.5)||toStrike<0) return null
  return toStrike<=.18 ? 'perfect' : toStrike<=.36 ? 'good' : null
}
// Who can be grabbed and thrown: webbed, staggered, downed or nearly
// finished. Shield/brute must be webbed or knocked down first --
// you do not pick up a riot shield that is still up.
export function throwableEnemy(e) {
  if (!e||e.hp<=0||['down','grabbed','thrown'].includes(e.state)) return false
  const need=ENEMY_KINDS[e.kind]?.webNeed??1
  const webbed=e.webbed>=need
  if (e.kind==='brute'||e.kind==='shield')
    return webbed||e.state==='knockdown'||e.state==='getup'
  return webbed||['stagger','flinch','knockdown','getup'].includes(e.state)||
    e.hp<=30
}
export const GADGETS = {
  impact:{max:3,regen:7.5,radius:4.6,dmg:14,label:'IMPACT WEB'},
  trip:{max:2,regen:11,radius:2.4,dmg:10,label:'TRIP WEB'},
}
export const PROP_KINDS = [
  {kind:'crate',label:'CRATE'},{kind:'trashcan',label:'TRASH CAN'},
  {kind:'barrel',label:'BARREL'},{kind:'cone',label:'CONE'},
  {kind:'manhole',label:'MANHOLE COVER'},
]
// Trip line: does a grounded enemy cross the planted segment?
export function tripTrigger(e,mine,radius=GADGETS.trip.radius) {
  if (!e||e.hp<=0||['down','launched','thrown','grabbed','knockdown',
      'webbed'].includes(e.state)) return false
  if (Math.abs(e.y-mine.y)>2.2) return false
  const vx=mine.x2-mine.x1,vz=mine.z2-mine.z1
  const t=Math.max(0,Math.min(1,
    ((e.x-mine.x1)*vx+(e.z-mine.z1)*vz)/Math.max(.01,vx*vx+vz*vz)))
  return Math.hypot(e.x-(mine.x1+vx*t),e.z-(mine.z1+vz*t))<radius
}

// First-crime tutorial: one prompt at a time, in the labels of the
// device in use, advancing on the action itself (or a timeout, so it
// can never gate the fight). Shown once; settings.combatTutorial
// remembers it. Pure text here, state in createCombat.
export const TUTORIAL_STEPS=['approach','attack','dodge','web','focus']
const BTN={
  attack:{keyboard:'J',touch:'the ATTACK button',gamepad:'X'},
  dodge:{keyboard:'Z',touch:'the DODGE button',gamepad:'clicking the left stick'},
  web:{keyboard:'K',touch:'the WEB button',gamepad:'RB'},
  heavy:{keyboard:'L',touch:'holding ATTACK',gamepad:'holding X'},
}
export const btnLabel=(action,device='keyboard')=>
  (BTN[action]||{})[device]||BTN[action]?.keyboard||action
export function tutorialText(step,device='keyboard') {
  const b=a=>btnLabel(a,device)
  return {
    approach:'CRIME AHEAD — follow the red marker and get close',
    attack:`TAP ${b('attack')} for the 3-hit combo · HOLD it to launch or finish`,
    dodge:`⚠ over an enemy = incoming — ${b('dodge')} at the last moment, then counter`,
    web:`${b('web')} web-shots stick enemies — webbed enemies take +50% damage`,
    focus:`FOCUS (blue bar): hold ${b('web')} at 50 to heal, at 100 ${b('heavy')} is a finisher`,
  }[step]||''
}

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const rand=(a,b)=>a+Math.random()*(b-a)

export function createCombat(ctx,{motor,settings,hurt,heal=()=>0,
    onCrimeStopped=null,gadgets=null,aim=null}) {
  // Camera aim in body convention; sims/tests without a lens fall
  // back to the body yaw they drive directly.
  const aimYaw=()=>{ const y=aim?.(); return Number.isFinite(y)?y:motor.yaw }
  const group = new T.Group(); group.name='combat'; ctx.scene.add(group)
  const enemies = []
  let encounter = null, spawnTimer = 9, combo = 0, comboTimer = 0
  let focus = 0, attack = null, buffered = null, bufferAge = 0
  let hitStop = 0, slowMo = 0, shake = 0, kick = 0, kickSide = 1
  let webCooldown = 0, senseFlash = 0, counterWindow = 0
  let prevDodge = false, elapsed = 0, kills = 0, crimesStopped = 0
  let hurtCooldown = 0, attackHeld = 0, holdArmed = true, note = '', noteTimer = 0
  let webHeld = 0, webHoldArmed = true
  let slotTimer = 0, blockHintAt = -99, healPose = 0
  let lockedTarget = null, leashNoteAt = -99
  // Iteration 3 state: style score/rank, gadget charges, throwables.
  let style = 0, styleBest = 0, encounterStyle = 0, lastMove = ''
  let lastMoveTimer = 0, rankShown = 'D', throwHintAt = -99
  const recentMoves = []
  // Gadget stats at the player's progression level (base table when
  // no provider is wired, e.g. sims/tests).
  const gadgetStats = () => gadgets ? gadgets(GADGETS) : GADGETS
  const charges = {impact:gadgetStats().impact.max,trip:gadgetStats().trip.max}
  const chargeTimer = {impact:0,trip:0}
  let gadgetCooldown = 0
  const props = [], mines = [], projectiles = []
  const stats = {throws:0,enemyThrows:0,gadgets:0,trips:0,perfectDodges:0,
    finishers:0,heals:0,dodges:0,webShots:0}
  // First-crime tutorial state (see TUTORIAL_STEPS). device follows
  // the input in use so prompts name the right button.
  let device='keyboard'
  let tutStep=settings?.combatTutorial===true?TUTORIAL_STEPS.length:0
  let tutTimer=0
  const tutFlags={}
  const tutActive=()=>tutStep<TUTORIAL_STEPS.length&&!!encounter
  function tutAdvance() { tutStep++; tutTimer=0
    for (const k in tutFlags) delete tutFlags[k] // each step earns its own action
    if (tutStep>=TUTORIAL_STEPS.length) {
      settings?.set?.('combatTutorial',true)
      note='THAT\'S THE LOT — full guide in Pause > Controls'; noteTimer=3.5
    } }
  // Accessibility / view helpers, read live so menu changes apply
  // mid-fight. Reduced shake also honours the OS setting when no
  // explicit choice has been stored (settings seeds it, this is the
  // belt to that braces for plain-object settings in tests/sims).
  const reducedShake=()=>settings?.reducedShake===true||
    (settings?.reducedShake===undefined&&typeof matchMedia==='function'&&
      matchMedia('(prefers-reduced-motion: reduce)').matches)
  const firstPerson=()=>settings?.firstPerson===true
  // The sticky soft lock, refreshed every tick from the camera aim.
  // It survives strafing, combo steps and brief cone exits (the
  // sticky margin), and dies with its enemy or the encounter.
  function updateLock(p) {
    if (!encounter) { lockedTarget=null; return null }
    if (lockedTarget&&(lockedTarget.hp<=0||lockedTarget.state==='down'||
        lockedTarget.state==='grabbed'||
        Math.hypot(lockedTarget.x-p.x,lockedTarget.z-p.z)>30))
      lockedTarget=null
    lockedTarget=pickTarget(enemies,p,aimYaw(),26,
      {firstPerson:firstPerson(),sticky:lockedTarget})
    return lockedTarget
  }
  const wrapAngle=a=>Math.atan2(Math.sin(a),Math.cos(a))
  // Turn the body onto the locked target at a capped rate: fast
  // enough that movement intent (which re-faces the body every motor
  // tick) cannot rotate the strike away, slow enough not to whip
  // the first-person limbs. Called in before() (pre-hit) and step()
  // (post-motor, so the rendered body agrees).
  function steerToTarget(dt) {
    const t=attack?.target
    if (!t||t.hp<=0||attack.name==='wallKick') return
    const p=motor.position
    const want=Math.atan2(t.x-p.x,t.z-p.z)
    const err=wrapAngle(want-motor.yaw)
    const rate=firstPerson()?11:8.5
    motor.yaw+=clamp(err,-rate*dt,rate*dt)
  }
  let revealed = true // index.js holds this false until the title is gone
  const pose = {name:null,u:0,wind:0,strike:0,recover:0,side:1}
  const tmpV = new T.Vector3(), tmpV2 = new T.Vector3(), UP = new T.Vector3(0,1,0)
  // Pooled impact particles (vertex-coloured) + web strands (thin
  // cylinders, so they read in first person where 1px lines vanish).
  const P = 240, pPos = new Float32Array(P*3), pVel = new Float32Array(P*3)
  const pCol = new Float32Array(P*3), pLife = new Float32Array(P)
  let pHead = 0
  const pGeo = new T.BufferGeometry()
  pGeo.setAttribute('position',new T.BufferAttribute(pPos,3))
  pGeo.setAttribute('color',new T.BufferAttribute(pCol,3))
  const particles = new T.Points(pGeo,new T.PointsMaterial({size:.09,vertexColors:true,
    transparent:true,opacity:.95,depthWrite:false}))
  particles.frustumCulled = false; group.add(particles)
  const strands = []
  for (let i=0;i<10;i++) {
    const mesh = new T.Mesh(new T.CylinderGeometry(.016,.016,1,5,1,true),
      new T.MeshBasicMaterial({color:0xf4f7ff,transparent:true,opacity:0,depthWrite:false}))
    mesh.frustumCulled=false; mesh.visible=false; group.add(mesh)
    strands.push({mesh,life:0})
  }
  // Crime beacon: a soft red pillar through the skyline plus a ring
  // on the street, so a crime can be found without opening the map.
  const beacon = new T.Mesh(new T.CylinderGeometry(1.05,1.6,64,18,1,true),
    new T.MeshBasicMaterial({color:0xff2a3c,transparent:true,opacity:.13,
      depthWrite:false,depthTest:false,blending:T.AdditiveBlending}))
  beacon.renderOrder = 9; beacon.visible = false; beacon.frustumCulled = false
  const beaconRing = new T.Mesh(new T.TorusGeometry(3.4,.09,8,40),
    new T.MeshBasicMaterial({color:0xff4050,transparent:true,opacity:.85,depthWrite:false}))
  beaconRing.rotation.x = Math.PI/2; beaconRing.visible = false
  beaconRing.frustumCulled = false
  group.add(beacon,beaconRing)
  // Expanding shockwave rings for ground pound / finisher landings.
  const rings = []
  for (let i=0;i<3;i++) {
    const mesh = new T.Mesh(new T.TorusGeometry(1,.05,8,44),
      new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false}))
    mesh.rotation.x = Math.PI/2; mesh.visible = false; mesh.frustumCulled = false
    group.add(mesh); rings.push({mesh,life:0,max:4})
  }
  let hud=null, hudText=null, hudArrow=null, hitMark=null, sense=null
  if (typeof document !== 'undefined') {
    hud = document.createElement('div')
    hud.style.cssText='position:fixed;right:18px;bottom:62px;z-index:6;text-align:right;pointer-events:none;'+
      'font:800 13px/1.45 system-ui,sans-serif;letter-spacing:.1em;color:#fff;'+
      'text-shadow:0 2px 8px #000c;display:none;white-space:pre-wrap;'+
      'background:rgba(10,10,18,.55);padding:8px 12px;border-radius:12px;max-width:92vw'
    hud.innerHTML='<div><span id="combat-arrow" style="display:inline-block;color:#ff5060;'+
      'font-size:17px;margin-right:6px">➤</span><span id="combat-hud"></span></div>'+
      '<div style="width:150px;height:7px;margin:5px 0 0 auto;background:#000a;'+
      'border:1px solid #fff8;border-radius:99px;overflow:hidden"><i style="display:block;height:100%;width:0%;'+
      'background:linear-gradient(90deg,#57c8ff,#b7ecff)"></i></div>'
    document.body.append(hud)
    hudText = hud.querySelector('#combat-hud')
    hudArrow = hud.querySelector('#combat-arrow')
    hitMark = document.createElement('div')
    hitMark.textContent = '✕'
    hitMark.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) scale(1.4);'+
      'z-index:6;pointer-events:none;font:800 20px system-ui,sans-serif;color:#fff;'+
      'text-shadow:0 1px 6px #000;opacity:0'
    sense = document.createElement('div')
    sense.style.cssText='position:fixed;inset:0;z-index:5;pointer-events:none;opacity:0;'+
      'background:radial-gradient(ellipse at center,transparent 46%,rgba(255,30,50,.5) 100%)'
    document.body.append(sense,hitMark)
  }
  const focusBar = hud?.querySelector('i')
  // Spider-sense tell over a winding-up enemy: a shared ! sprite.
  let senseTex = null, senseTexHeavy = null
  if (typeof document !== 'undefined') {
    // White base, tinted per tell: yellow normal, red heavy. Heavy
    // also carries a double-! and a thicker rim, so the two tells
    // differ by shape and size, not colour alone.
    const makeTell=(marks,rim)=>{
      const c = document.createElement('canvas'); c.width = c.height = 64
      const g = c.getContext('2d')
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32,32,27,0,7); g.fill()
      g.lineWidth = rim; g.strokeStyle = '#1a1a1a'; g.stroke()
      g.fillStyle = '#1a1a1a'
      g.font = '900 '+(marks.length>1?34:40)+'px system-ui,sans-serif'
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(marks,32,34)
      return new T.CanvasTexture(c)
    }
    senseTex = makeTell('!',4); senseTexHeavy = makeTell('!!',8)
  }
  // Soft-lock marker: a small diamond over the locked enemy, so the
  // player can see who the next strike will track (FP and TP).
  let lockMark = null
  if (typeof document !== 'undefined') {
    const c=document.createElement('canvas'); c.width=c.height=64
    const g=c.getContext('2d')
    g.strokeStyle='#ffd76a'; g.lineWidth=7
    g.beginPath(); g.moveTo(32,6); g.lineTo(58,32); g.lineTo(32,58)
    g.lineTo(6,32); g.closePath(); g.stroke()
    lockMark=new T.Sprite(new T.SpriteMaterial({
      map:new T.CanvasTexture(c),transparent:true,depthTest:false}))
    lockMark.scale.set(.34,.34,1); lockMark.renderOrder=9
    lockMark.visible=false; group.add(lockMark)
  }
  let audio = null, noiseBuf = null
  // Layered procedural impact sound: a pitched thock plus filtered
  // noise (the part that reads as contact in FP), stereo-panned by
  // bearing where the caller knows it. pitch means: tell = the cue
  // frequency, hit = damage dealt, whoosh = swing duration.
  function thump(kind,pitch=0,pan=0,gainScale=1) {
    try {
      if (typeof window==='undefined') return
      audio ??= new (window.AudioContext||window.webkitAudioContext)()
      if (audio.state==='suspended') audio.resume()
      const t=audio.currentTime
      const out=audio.createGain(); out.gain.value=gainScale
      if (audio.createStereoPanner && pan) {
        const panner=audio.createStereoPanner()
        panner.pan.value=clamp(pan,-.85,.85)
        out.connect(panner).connect(audio.destination)
      } else out.connect(audio.destination)
      const tone=(type,f0,f1,dur,gain,at=0)=>{
        const o=audio.createOscillator(), g=audio.createGain()
        o.type=type
        o.frequency.setValueAtTime(Math.max(30,f0),t+at)
        o.frequency.exponentialRampToValueAtTime(Math.max(30,f1),t+at+dur)
        g.gain.setValueAtTime(gain,t+at)
        g.gain.exponentialRampToValueAtTime(.001,t+at+dur)
        o.connect(g).connect(out); o.start(t+at); o.stop(t+at+dur+.03)
      }
      const noise=(f0,f1,dur,gain,type='bandpass')=>{
        if (!noiseBuf) {
          noiseBuf=audio.createBuffer(1,audio.sampleRate*.35,audio.sampleRate)
          const d=noiseBuf.getChannelData(0)
          for (let i=0;i<d.length;i++) d[i]=(Math.random()*2-1)*(1-i/d.length)
        }
        const src=audio.createBufferSource(); src.buffer=noiseBuf
        const filter=audio.createBiquadFilter(); filter.type=type
        filter.frequency.setValueAtTime(f0,t)
        filter.frequency.exponentialRampToValueAtTime(Math.max(40,f1),t+dur)
        const g=audio.createGain()
        g.gain.setValueAtTime(gain,t)
        g.gain.exponentialRampToValueAtTime(.001,t+dur)
        src.connect(filter).connect(g).connect(out)
        src.start(t); src.stop(t+dur+.03)
      }
      const lift=kind==='hit'?1+Math.min(combo,20)*.02:1
      if (kind==='tell') tone('triangle',pitch,pitch*1.5,.13,.06)
      else if (kind==='web') { tone('triangle',900,240,.12,.1); noise(2600,900,.1,.05,'highpass') }
      else if (kind==='whoosh') noise(pitch&&pitch<.45?1500:950,320,.16,.07)
      else if (kind==='throw') { noise(700,2400,.22,.09); tone('sine',220,90,.2,.06) }
      else if (kind==='clank') { tone('square',1400,900,.09,.05); noise(3200,1800,.07,.06,'highpass') }
      else if (kind==='crash') { tone('sine',95,42,.28,.3); noise(1400,220,.3,.22,'lowpass') }
      else if (kind==='gadget') { tone('triangle',1250,320,.18,.13); noise(3000,700,.2,.1) }
      else if (kind==='trip') { tone('square',1850,700,.08,.07); tone('triangle',900,240,.14,.09,.03) }
      else if (kind==='perfect') { tone('sine',880,880,.16,.12); tone('sine',1318,1318,.22,.12,.07) }
      else if (kind==='rankup') { tone('triangle',659,659,.12,.1); tone('triangle',988,988,.18,.11,.08) }
      else if (kind==='empty') tone('square',240,180,.07,.05)
      else { // hit: heavier damage = lower, longer, noisier thock
        const dmg=pitch||10
        tone('sine',(175-Math.min(dmg,30)*2.6)*lift,52,.15+Math.min(dmg,30)*.004,.24)
        noise(1900,420,.09,.13)
      }
    } catch {}
  }
  // Style bookkeeping: variety-scaled points, rank-up note/sound.
  function addStyle(name) {
    const repeat=recentMoves.filter(m=>m===name).length
    const variety=new Set(recentMoves).size
    const pts=stylePoints(name,{variety,repeat,combo})
    style+=pts; encounterStyle+=pts
    styleBest=Math.max(styleBest,style)
    recentMoves.push(name); if (recentMoves.length>8) recentMoves.shift()
    lastMove=MOVE_NAMES[name]||name; lastMoveTimer=1.6
    const rank=styleRank(style)
    if (rank!==rankShown) {
      rankShown=rank
      if (rank!=='D') {
        focus=clamp(focus+3,0,100)
        note='STYLE '+rank+' — '+style.toLocaleString()+' PTS'
        noteTimer=Math.max(noteTimer,1.8); thump('rankup')
      }
    }
    return pts
  }
  const burstCol = new T.Color()
  function burst(x,y,z,n=14,speed=3.4,hex=0xffffff) {
    burstCol.setHex(hex)
    for (let i=0;i<n;i++) {
      const j=pHead; pHead=(pHead+1)%P
      pPos.set([x,y,z],j*3); pCol.set([burstCol.r,burstCol.g,burstCol.b],j*3)
      const a=rand(0,Math.PI*2), e=rand(-.7,1)
      pVel.set([Math.cos(a)*speed*rand(.3,1),e*speed,Math.sin(a)*speed*rand(.3,1)],j*3)
      pLife[j]=rand(.25,.55)
    }
    pGeo.attributes.color.needsUpdate = true
  }
  function strand(x1,y1,z1,x2,y2,z2,hex=0xf4f7ff,life=.3) {
    const s = strands.find(s=>s.life<=0) || strands[0]
    tmpV.set(x2-x1,y2-y1,z2-z1)
    const len = Math.max(.01,tmpV.length())
    s.mesh.position.set((x1+x2)/2,(y1+y2)/2,(z1+z2)/2)
    s.mesh.scale.set(1,len,1)
    s.mesh.quaternion.setFromUnitVectors(UP,tmpV.normalize())
    s.mesh.material.color.setHex(hex)
    s.mesh.material.opacity = .95; s.mesh.visible = true; s.life = life
  }
  function shockwave(x,y,z,max=4.4,hex=0xffffff) {
    const r = rings.find(r=>r.life<=0) || rings[0]
    r.mesh.position.set(x,y+.12,z); r.mesh.material.color.setHex(hex)
    r.mesh.visible = true; r.life = .45; r.max = max
  }
  function spotClear(x,z) {
    // Not inside a building: reject spots a tall solid overlaps.
    try {
      const shapes = motor.geo?.query(x-2,z-2,x+2,z+2,[],STREET_Y-1,STREET_Y+8)
      if (!shapes) return true
      for (const s of shapes) {
        if (s.dynamic || s.player === false) continue
        if ((s.maxY ?? 0) > STREET_Y+4 && motor.geo.overlap(s,x,z,.6)) return false
      }
    } catch { return true }
    return true
  }
  // Kind silhouettes: colour + build + weapon prop, readable at
  // distance before the tell even starts.
  // Kind reads at distance by palette + silhouette; within a kind
  // every thug varies (shirt/bottom/shoes/accent/hair/gear below),
  // so a gang is five people, not five copies in one uniform.
  const KIND_LOOK = {
    brawler:{top:[0x3a3f4a,0x6e2a30,0x2c4a3a,0x463a5c,0x8a4a2a,0x2a435f],
      height:1.74,build:1.05},
    bat:    {top:[0x9a5a24,0x7a3a1a,0xa86a2e,0x6e4a2f],height:1.76,build:1.07},
    gunner: {top:[0x1e2a3a,0x23232a,0x2c3e57,0x1d2c2c],height:1.72,build:.98},
    shield: {top:[0x24365e,0x1d2c4e,0x2a3a5e],height:1.8,build:1.15},
    brute:  {top:[0x5e1f1f,0x4a1818,0x3d2020],height:2.02,build:1.46},
  }
  const THUG_SHIRTS=[0xd8d5cc,0x22262c,0x8c8c84,0x6e2a30,0x33507d,0xb08a3e,0x39584a]
  const THUG_BOTTOMS=[0x2c3e57,0x1c1f24,0x3d434c,0x2a3038,0x4a453e,0x1e3a5f,0x3d4a2e]
  const THUG_SHOES=[0xd8d5cc,0x1a1a1c,0x6e2a30,0x33507d,0x9a6a34,0x8c8c84]
  const THUG_HAIR=['crop','curly','buzz','bun','ponytail','cap','bald','long','bob']
  // Throwable street props gathered at the crime: the pooled street
  // dressing is not ours to steal, so combat brings its own crates,
  // cans, barrels, cones and a manhole cover, ringed so they read as
  // usable. Thrown props break and respawn at home after a while.
  function propMesh(kind) {
    const g=new T.Group()
    const add=(geo,mat,x=0,y=0,z=0,rx=0,rz=0)=>{
      const m=new T.Mesh(geo,mat); m.position.set(x,y,z)
      m.rotation.x=rx; m.rotation.z=rz; m.castShadow=true
      m.frustumCulled=false; g.add(m); return m
    }
    const wood=new T.MeshStandardMaterial({color:0x9a6b3f,roughness:.85})
    const darkWood=new T.MeshStandardMaterial({color:0x6e4a2a,roughness:.9})
    const metal=new T.MeshStandardMaterial({color:0x5d6a72,roughness:.4,metalness:.65})
    if (kind==='crate') {
      add(new T.BoxGeometry(.72,.72,.72),wood,0,.36,0)
      for (const y of [.08,.64]) add(new T.BoxGeometry(.78,.09,.78),darkWood,0,y,0)
      add(new T.BoxGeometry(.78,.09,.1),darkWood,0,.36,.34,0,.7)
      add(new T.BoxGeometry(.78,.09,.1),darkWood,0,.36,-.34,0,-.7)
    } else if (kind==='trashcan') {
      add(new T.CylinderGeometry(.3,.26,.78,14),metal,0,.39,0)
      add(new T.CylinderGeometry(.33,.33,.07,14),
        new T.MeshStandardMaterial({color:0x39434a,roughness:.5,metalness:.6}),0,.82,0)
      for (let i=0;i<3;i++) add(new T.TorusGeometry(.295,.016,6,20),darkWood,0,.18+i*.24,0,Math.PI/2)
    } else if (kind==='barrel') {
      const blue=new T.MeshStandardMaterial({color:0x2456a8,roughness:.55,metalness:.25})
      add(new T.CylinderGeometry(.31,.31,.88,16),blue,0,.44,0)
      for (const y of [.14,.44,.74]) add(new T.TorusGeometry(.315,.02,6,22),metal,0,y,0,Math.PI/2)
    } else if (kind==='cone') {
      const orange=new T.MeshStandardMaterial({color:0xe85d1a,roughness:.7})
      add(new T.ConeGeometry(.26,.68,14),orange,0,.38,0)
      add(new T.CylinderGeometry(.17,.2,.14,14),
        new T.MeshStandardMaterial({color:0xf2f2f2,roughness:.6}),0,.4,0)
      add(new T.BoxGeometry(.5,.05,.5),orange,0,.025,0)
    } else { // manhole cover: heavy disc, the best throw in the game
      add(new T.CylinderGeometry(.42,.42,.07,22),
        new T.MeshStandardMaterial({color:0x33383d,roughness:.45,metalness:.75}),0,.1,0,0,.12)
      add(new T.TorusGeometry(.3,.025,6,24),metal,0,.14,0,Math.PI/2,.12)
    }
    const ring=new T.Mesh(new T.TorusGeometry(.62,.028,6,28),
      new T.MeshBasicMaterial({color:0xffc46a,transparent:true,opacity:.0,depthWrite:false}))
    ring.rotation.x=Math.PI/2; ring.position.y=.06; ring.frustumCulled=false
    g.add(ring); g.userData.ring=ring
    return g
  }
  function spawnProps(centre) {
    PROP_KINDS.forEach((def,i)=>{
      const a=i/PROP_KINDS.length*Math.PI*2+.6, d=3.4+(i%2)*2.1
      let x=centre.x+Math.sin(a)*d, z=centre.z+Math.cos(a)*d
      if (!spotClear(x,z)) { x=centre.x+Math.sin(a)*1.8; z=centre.z+Math.cos(a)*1.8 }
      const mesh=propMesh(def.kind)
      mesh.position.set(x,centre.y,z); mesh.rotation.y=rand(0,6.3)
      group.add(mesh)
      props.push({kind:def.kind,label:def.label,mesh,x,y:centre.y,z,
        homeX:x,homeY:centre.y,homeZ:z,vx:0,vy:0,vz:0,spin:0,spinAxis:rand(0,6.3),
        state:'idle',respawn:0})
    })
  }
  function clearProps() {
    for (const pr of props) {
      group.remove(pr.mesh)
      pr.mesh.traverse(o=>{ o.geometry?.dispose(); o.material?.dispose() })
    }
    props.length=0
    for (const m of mines) {
      group.remove(m.mesh)
      m.mesh.traverse(o=>{ o.geometry?.dispose(); o.material?.dispose() })
    }
    mines.length=0
    for (const pr of projectiles) {
      group.remove(pr.mesh); pr.mesh.geometry.dispose(); pr.mesh.material.dispose()
    }
    projectiles.length=0
  }
  function spawnEnemy(kind,x,z,enter=false) {
    const look=KIND_LOOK[kind], stats=ENEMY_KINDS[kind]
    const seed=9000+Math.floor(rand(0,99999))
    const spec=figureSpec(seededRolls(seed))
    const pick=list=>list[Math.floor(Math.random()*list.length)]
    const roll=Math.random
    Object.assign(spec,{age:'adult',dress:false,bag:false,backpack:false,coffee:false,
      shopping:false,headscarf:false,hivis:false,tie:false,glasses:false,
      // Hero figure (npc-figure): 1024 face, skin sheen, cloth detail
      // and thug gear; menace brows + scar/beard variety per spawn.
      hero:true,menace:true,scar:roll()<.4,gear:Math.floor(roll()*4),
      top:pick(look.top),shirt:pick(THUG_SHIRTS),
      bottom:pick(THUG_BOTTOMS),shoes:pick(THUG_SHOES),
      accent:pick(THUG_SHIRTS),
      jacket:kind==='brute'?roll()<.3:roll()<.75,
      sleeves:kind==='brute'?roll()<.35:roll()<.7,
      hood:kind==='brawler'&&roll()<.3,
      pattern:pick([0,0,1,2,3]),
      beard:spec.body!=='fem'&&roll()<.42,
      stubble:spec.body!=='fem'&&roll()<.45,
      body:kind==='brute'?'broad':kind==='shield'?(roll()<.7?'broad':'masc')
        :spec.body==='older'?'masc':spec.body,
      hairStyle:kind==='gunner'?(roll()<.6?'cap':pick(THUG_HAIR))
        :kind==='brute'?(roll()<.55?'bald':pick(THUG_HAIR)):pick(THUG_HAIR),
      shorts:false,scarf:false,headphones:false,stoop:0,
      height:look.height+rand(-.04,.06),build:look.build+rand(-.04,.05)})
    const fig=makeFigure({detailed:true,seed,spec})
    const props=[]
    const propMat=new T.MeshStandardMaterial({color:0x14161a,roughness:.45,metalness:.35})
    if (kind==='bat') { // wooden bat, tapered barrel + knob
      const bat=new T.Mesh(new T.CylinderGeometry(.042,.02,.82,10),
        new T.MeshStandardMaterial({color:0xb07a3e,roughness:.8}))
      bat.position.set(0,-.48,.04); bat.rotation.x=1.15
      const knob=new T.Mesh(new T.CylinderGeometry(.035,.035,.03,10),bat.material)
      knob.position.set(0,-.09,.04); knob.rotation.x=1.15
      bat.frustumCulled=knob.frustumCulled=false
      fig.bones.forearmR.add(bat,knob); props.push(bat,knob)
    } else if (kind==='gunner') {
      const gun=new T.Mesh(new T.BoxGeometry(.05,.1,.3),propMat)
      gun.position.set(0,-.36,.06); gun.rotation.x=1.5
      const sight=new T.Mesh(new T.BoxGeometry(.015,.03,.05),
        new T.MeshBasicMaterial({color:0xff3040}))
      sight.position.set(0,-.42,.1)
      gun.frustumCulled=sight.frustumCulled=false
      fig.bones.forearmR.add(gun,sight); props.push(gun,sight)
    } else if (kind==='shield') { // riot shield on the left forearm
      const shield=new T.Mesh(new T.BoxGeometry(.58,.92,.045),
        new T.MeshStandardMaterial({color:0x2a3444,roughness:.35,metalness:.55}))
      shield.position.set(0,.16,.34); shield.rotation.x=-.06
      const window_=new T.Mesh(new T.BoxGeometry(.4,.14,.02),
        new T.MeshStandardMaterial({color:0x9fc4d8,roughness:.15,metalness:.2,
          transparent:true,opacity:.75}))
      window_.position.set(0,.42,.37); window_.rotation.x=-.06
      const stripe=new T.Mesh(new T.BoxGeometry(.58,.09,.02),
        new T.MeshBasicMaterial({color:0xffc46a}))
      stripe.position.set(0,-.14,.37); stripe.rotation.x=-.06
      shield.frustumCulled=window_.frustumCulled=stripe.frustumCulled=false
      fig.bones.torso.add(shield,window_,stripe) // always up front
      props.push(shield,window_,stripe)
    }
    group.add(fig.group)
    const barBg=new T.Sprite(new T.SpriteMaterial({color:0x111111,transparent:true,opacity:.75,depthTest:false}))
    barBg.scale.set(.72,.09,1); barBg.position.y=2.08; barBg.renderOrder=8; fig.group.add(barBg)
    const bar=new T.Sprite(new T.SpriteMaterial({color:0xff3b4e,transparent:true,opacity:.95,depthTest:false}))
    bar.scale.set(.68,.055,1); bar.position.y=2.08; bar.renderOrder=8; fig.group.add(bar)
    let tell=null
    if (senseTex) {
      tell=new T.Sprite(new T.SpriteMaterial({map:senseTex,transparent:true,depthTest:false}))
      tell.scale.set(.42,.42,1); tell.position.y=2.56; tell.renderOrder=9
      tell.visible=false; fig.group.add(tell)
    }
    // Ground ring on the strike clock: shrinks to the enemy as the
    // windup completes, so the dodge moment is readable in FP too.
    const tellRing=new T.Mesh(new T.TorusGeometry(1,.035,6,36),
      new T.MeshBasicMaterial({color:0xffc46a,transparent:true,opacity:0,depthWrite:false}))
    tellRing.rotation.x=Math.PI/2; tellRing.visible=false
    tellRing.frustumCulled=false; group.add(tellRing)
    const e={fig,kind,props,tellRing,x,y:encounter.y,z,homeX:x,homeZ:z,
      vx:0,vy:0,vz:0,yaw:rand(0,Math.PI*2),hp:stats.hp,maxHp:stats.hp,
      poise:stats.poise,poiseMax:stats.poise,poiseAt:0,
      bar,barBg,tell,state:enter?'enter':'chase',attackName:null,
      age:rand(0,2),phase:rand(0,6),windup:0,windupTotal:1,cooldown:rand(.45,1.3),
      webbed:0,stagger:0,flash:0,strafe:Math.random()<.5?-1:1,
      slot:0,slotIndex:0,spin:0,tiltX:0,tiltZ:0,hitSide:1,bounced:false,
      gaitPhase:rand(0,6),speedNow:0,height:spec.height||1.72,
      chargeVx:0,chargeVz:0,chargeHit:false,downAge:0,thrownHit:false,
      baseScale:fig.group.scale.clone()}
    enemies.push(e)
    return e
  }
  function spawnWave(index,runIn=false) {
    const kinds=encounter.waves[index]
    encounter.wave=index
    const p=motor.position
    kinds.forEach((kind,i)=>{
      let x,z
      if (runIn) {
        // Reinforcements run in from the edge of the crime area on
        // the player's side -- inside the leash, never materialising
        // inside the fight and never spawning out where a fleeing
        // player has dragged the encounter.
        const a=Math.atan2(p.x-encounter.x,p.z-encounter.z)+rand(-.9,.9)
        const d=rand(16,22)
        x=encounter.x+Math.sin(a)*d; z=encounter.z+Math.cos(a)*d
        if (!spotClear(x,z)) { x=encounter.x+rand(-4,4); z=encounter.z+rand(-4,4) }
      } else {
        const a=rand(0,Math.PI*2), d=rand(1.6,5.2)
        x=encounter.x+Math.sin(a)*d; z=encounter.z+Math.cos(a)*d
        if (!spotClear(x,z)) { x=encounter.x+Math.sin(a)*1.2; z=encounter.z+Math.cos(a)*1.2 }
      }
      spawnEnemy(kind,x,z,runIn)
    })
  }
  function spawnEncounter(p,forced=null,crimeKey=null) {
    let centre = forced
    if (!centre) {
      for (let i=0;i<9 && !centre;i++) {
        const spot = crimeSpot(p,aimYaw(),Math.random())
        if (spotClear(spot.x,spot.z)) centre = spot
      }
      centre ??= crimeSpot(p,aimYaw(),.5)
    }
    const key=CRIMES[crimeKey]?crimeKey
      :crimeKeys[Math.floor(Math.random()*crimeKeys.length)]
    const crime=CRIMES[key]
    encounter={x:centre.x,y:centre.y ?? STREET_Y+.15,z:centre.z,
      type:key,name:crime.name,reward:crime.reward,waves:crime.waves,
      wave:0,waveTimer:0,age:0,aggro:false,away:0,
      total:crime.waves.reduce((n,w)=>n+w.length,0)}
    spawnWave(0)
    encounterStyle=0; style=0; rankShown='D'; recentMoves.length=0
    beacon.position.set(encounter.x,encounter.y+32,encounter.z)
    beaconRing.position.set(encounter.x,encounter.y+.1,encounter.z)
    beacon.visible = beaconRing.visible = true
    setDynamicMapPlace('crime',{name:crime.name+' in progress',kind:'crime',
      x:encounter.x,y:encounter.y,z:encounter.z})
    note=crime.name.toUpperCase()+' IN PROGRESS — FOLLOW THE RED MARKER'
    noteTimer=4
  }
  function clearEncounter(escaped=false) {
    for (const e of enemies) {
      group.remove(e.fig.group); group.remove(e.tellRing)
      // Figure geometry/materials are shared with the street crowd;
      // only this enemy's own sprites/props/rings are ours to dispose.
      e.bar?.material.dispose(); e.barBg?.material.dispose()
      e.tell?.material.dispose()
      e.tellRing?.geometry.dispose(); e.tellRing?.material.dispose()
      for (const prop of e.props||[]) {
        prop.geometry?.dispose(); prop.material?.dispose()
      }
    }
    enemies.length=0; encounter=null; clearProps(); lockedTarget=null
    style=0; rankShown='D'; recentMoves.length=0; lastMove=''
    attack=null; buffered=null; pose.name=null; counterWindow=0
    beacon.visible = beaconRing.visible = false
    setDynamicMapPlace('crime',null)
    spawnTimer = escaped ? rand(28,45) : rand(45,75)
  }
  function damageEnemy(e,attackName,p) {
    if (e.state==='grabbed') return 0 // in your hands, not a target
    const a=ATTACKS[attackName], stats=ENEMY_KINDS[e.kind]
    const webbed=e.webbed>=stats.webNeed
    // Finisher KOs normal kinds; brute/shield take a huge chunk and
    // a poise break instead of dying outright (PS5 rule).
    let base=a.dmg
    if (attackName==='finisher'&&(e.kind==='brute'||e.kind==='shield')) base=95
    const blocked=shieldBlocks(e,p,attackName)
    let dmg=enemyDamage(e.kind,base,webbed)
    if (blocked) dmg=Math.max(1,Math.round(dmg*.12))
    if (e.state==='knockdown'||e.state==='getup')
      dmg=Math.round(dmg*1.35) // grounded punish
    e.hp-=dmg; e.flash=1; e.hitAge=0; combo++; comboTimer=3.2
    if (!blocked) addStyle(attackName)
    if (combo===10||combo===20||combo===30) {
      focus=clamp(focus+9,0,100)
      note='x'+combo+' COMBO +FOCUS'; noteTimer=1.6
    }
    if (encounter) encounter.aggro=true
    focus=clamp(focus+(attackName==='finisher'?0:2.2+combo*.08),0,100)
    const dx=e.x-p.x,dz=e.z-p.z,d=Math.max(.01,Math.hypot(dx,dz))
    // Off-centre hits spin the body; mass resists knockback.
    e.hitSide=(dx*Math.cos(aimYaw())-dz*Math.sin(aimYaw()))>=0?1:-1
    e.spin+=e.hitSide*a.knock*.55*stats.mass
    if (attackName!=='webYank') {
      const knock=a.knock*stats.mass*(blocked?.25:1)
      e.vx+=dx/d*knock; e.vz+=dz/d*knock
    }
    // Poise: guard breakers and webbed hits chew it fast; a break
    // launches or knocks down and resets poise a little higher.
    e.poise-=poiseDamage(attackName,blocked?dmg*2:dmg)*(webbed?1.4:1)
    e.poiseAt=elapsed
    const broke=e.poise<=0&&e.hp>0
    if (broke) {
      e.poise=e.poiseMax*1.15
      focus=clamp(focus+6,0,100)
      burst(e.x,e.y+1.5,e.z,22,4.2,0xffc46a)
    }
    const armoured=(e.kind==='brute'||e.kind==='shield')&&
      !GUARD_BREAKERS.includes(attackName)&&!webbed&&!broke
    if (e.hp>0) {
      if (blocked) {
        // Shield holds: spark, clank, tiny pushback, teach the answer.
        burst(e.x-dx/d*.5,e.y+1.3,e.z-dz/d*.5,12,2.6,0xbfd8ff)
        thump('clank')
        if (elapsed-blockHintAt>6) {
          blockHintAt=elapsed
          note='SHIELD BLOCKS — WEB THEM, LAUNCH, HOOK OR HIT FROM BEHIND'
          noteTimer=2.6
        }
        if (e.state!=='windup') { e.state='flinch'; e.stagger=.18 }
      } else if ((attackName==='hook'||attackName==='sweep'||
          attackName==='roundhouse')&&e.y<=p.y+.4&&!armoured) {
        // Combo finisher floors them (poise break or not); airborne
        // targets still launch/juggle via the branch below.
        e.state='knockdown'; e.stagger=1.05; e.windup=0; e.downAge=0
      } else if (a.launch>0||e.y>p.y+.4||broke&&a.launch>=-1&&attackName!=='sweep') {
        e.vy=Math.max(e.vy,a.launch>0?a.launch:5.2)
        e.state='launched'; e.bounced=false; e.windup=0
      } else if (attackName==='hook'&&!armoured||attackName==='sweep'||
          attackName==='roundhouse'||broke) {
        // The combo's third hit puts them on the floor (launch 3.2
        // above only wins when it actually lifts them: see order --
        // hook launch is handled by the launched branch when airborne).
        e.state='knockdown'; e.stagger=1.05; e.windup=0; e.downAge=0
      } else if (armoured) {
        // Brute/shield armour through light hits: flinch only, and a
        // windup already started keeps coming (red tell = respect it).
        if (e.state!=='windup'&&e.state!=='charge') {
          e.state='flinch'; e.stagger=.22
        }
      } else {
        e.state='stagger'; e.windup=0
        e.stagger=attackName==='counter'||attackName==='groundPound'?.8
          :dmg>=16?.62:.48
      }
    }
    hitStop=Math.max(hitStop,blocked?a.stop*.5:a.stop)
    if (!blocked&&(attackName==='hook'||attackName==='counter'||
        attackName==='groundPound')) slowMo=Math.max(slowMo,.12)
    shake=Math.max(shake,blocked?a.shake*.5:a.shake)
    kick=Math.max(kick,a.shake); kickSide=pose.side
    const killed=e.hp<=0
    if (hitMark) {
      // FP/TP hitmark: gold star on a KO, bigger on heavy hits.
      hitMark.textContent=killed?'✦':'✕'
      hitMark.style.color=killed?'#ffd76a':dmg>=18?'#ffb35c':'#fff'
      hitMark.style.transform='translate(-50%,-50%) scale('+
        (killed?2.1:dmg>=18?1.75:1.4)*(firstPerson()?1.35:1)+')'
      hitMark.style.opacity=.95
    }
    const burstHex=attackName==='finisher'||killed?0xffd76a
      :attackName==='impactWeb'||attackName==='tripWeb'?0xbfe9ff
      :attackName==='propThrow'||attackName==='enemyThrow'?0xffb35c:0xffffff
    burst(e.x,e.y+1.35,e.z,Math.round(12+dmg*.9),
      3.2+Math.min(dmg,30)*.07,burstHex)
    if (!blocked&&dmg>=19) shockwave(e.x,e.y,e.z,2.6,burstHex)
    if (!blocked) thump('hit',dmg,clamp(-relativeBearing(aimYaw(),p,e)*.55,-.8,.8))
    if (e.hp<=0&&e.state!=='down') {
      e.state='down'; e.age=0; e.downAge=0; kills++
      focus=clamp(focus+5,0,100)
      burst(e.x,e.y+1,e.z,26,4,0xffd76a)
      if (attackName==='finisher') slowMo=Math.max(slowMo,.5)
    }
    return dmg
  }
  const NO_LUNGE = ['propThrow','enemyThrow','impactWeb','tripWeb',
    'wallKick','ceilingDrop']
  function startAttack(name,p,input,payload=null) {
    const range = name==='webStrike'?17:name==='webYank'?15
      :name==='finisher'?6:name==='wallKick'||name==='ceilingDrop'?14
      :name==='impactWeb'||name==='propThrow'||name==='enemyThrow'?22:8
    // Grab first, so soft lock-on aims the throw at somebody else.
    if (name==='enemyThrow'&&payload) {
      payload.state='grabbed'; payload.windup=0; payload.webbed=0
    }
    if (name==='propThrow'&&payload) payload.state='held'
    const target=pickTarget(enemies,p,aimYaw(),range,
      {firstPerson:firstPerson(),sticky:lockedTarget})
    if (target) lockedTarget=target
    attack={name,age:0,hitDone:false,target,payload,stepDone:0,
      stepDist:0,stepX:Math.sin(aimYaw()),stepZ:Math.cos(aimYaw())}
    pose.name=name
    pose.side=['cross','hook','airCross','sweep','airSpin'].includes(name)?-1:1
    thump(name==='propThrow'||name==='enemyThrow'?'throw':'whoosh',
      ATTACKS[name].dur)
    if (encounter) encounter.aggro=true
    if (name==='groundPound') { motor.velocity.y=-27; return }
    if (name==='meteor') motor.velocity.y=Math.min(motor.velocity.y,-17)
    if (name==='airUpper'||name==='launcher')
      motor.velocity.y=Math.max(motor.velocity.y,name==='airUpper'?7.4:7.2)
    if (name==='airSpin') motor.velocity.y=Math.max(motor.velocity.y,2.4)
    if (name==='ceilingDrop'&&input) {
      // Let go of the ceiling: parkour exits the crawl on grip loss.
      input.grip=false; input.gripDown=false
      motor.velocity.y=Math.min(motor.velocity.y,-13)
    }
    const a0=ATTACKS[name]
    if (a0.step) {
      // Root motion: every core press travels, even point-blank
      // (step through to striking distance, never past the body)
      // and even on a whiff (step toward the aim at 70%).
      if (target) {
        const dx=target.x-p.x,dz=target.z-p.z,d=Math.max(.01,Math.hypot(dx,dz))
        attack.stepX=dx/d; attack.stepZ=dz/d
        attack.stepDist=Math.min(a0.step,Math.max(.22,d-1.05))
      } else attack.stepDist=a0.step*.7
    }
    if (!target) return
    const dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz)
    // Wall kick keeps facing the wall (the cling); everything else
    // turns onto its target -- most of the way at once in third
    // person, a capped step in first so the limbs do not whip under
    // the lens. steerToTarget finishes the turn through the windup.
    if (name!=='wallKick') {
      const err=wrapAngle(Math.atan2(dx,dz)-motor.yaw)
      const cap=firstPerson()?.55:1.25
      motor.yaw+=clamp(err,-cap,cap)
    }
    const a=ATTACKS[name]
    if (name==='webStrike') {
      strand(p.x,p.y+1.35,p.z,target.x,target.y+1.3,target.z); thump('web')
      motor.velocity.x=dx/Math.max(d,.01)*22; motor.velocity.z=dz/Math.max(d,.01)*22
      motor.velocity.y=Math.max(motor.velocity.y,3.5)
    } else if (name==='webYank') {
      strand(p.x,p.y+1.35,p.z,target.x,target.y+1.2,target.z); thump('web')
    } else if (name==='meteor'||name==='ceilingDrop') {
      // Dive onto the target, not just straight down.
      motor.velocity.x=dx/Math.max(d,.01)*Math.min(9,d*2.2)
      motor.velocity.z=dz/Math.max(d,.01)*Math.min(9,d*2.2)
    } else if (!NO_LUNGE.includes(name)&&d>a.range*.72) {
      // Close to striking distance without stacking speed through
      // the target: only top up the velocity already toward them.
      const along=(motor.velocity.x*dx+motor.velocity.z*dz)/Math.max(d,.01)
      // First person lunges a touch harder: no body in frame to
      // judge the last half-metre by, so the fist must travel it.
      const lunge=Math.max(0,Math.min(a.lunge*(firstPerson()?1.3:1),
        (d-a.range*.62)*7.5)-along)
      motor.velocity.x+=dx/Math.max(d,.01)*lunge
      motor.velocity.z+=dz/Math.max(d,.01)*lunge
    }
    if (name==='finisher') { slowMo=Math.max(slowMo,.3); stats.finishers++
      focus=clamp(focus-100,0,100) }
  }
  // Aim point for a thrown thing: the locked target's chest, led a
  // little, or straight ahead of the player.
  function throwAim(p,target,speed) {
    if (target&&target.hp>0) {
      const d=Math.hypot(target.x-p.x,target.z-p.z)
      const lead=clamp(d/speed,0,.8)*.55
      return {x:target.x+(target.vx||0)*lead,y:target.y+1.1,
        z:target.z+(target.vz||0)*lead,d}
    }
    return {x:p.x+Math.sin(aimYaw())*14,y:p.y+1.1,
      z:p.z+Math.cos(aimYaw())*14,d:14}
  }
  function resolveHit(p,grounded) {
    const name=attack.name, a=ATTACKS[name]
    let hitAny=false
    if (name==='propThrow'&&attack.payload) {
      const pr=attack.payload, speed=18, aim=throwAim(p,attack.target,speed)
      const dx=aim.x-pr.x,dz=aim.z-pr.z,d=Math.max(.01,Math.hypot(dx,dz))
      pr.state='thrown'; pr.spin=rand(7,11)
      pr.vx=dx/d*speed; pr.vz=dz/d*speed
      pr.vy=clamp((aim.y-pr.y)*1.6+d*.32,2.5,9)
      strand(p.x,p.y+1.6,p.z,pr.x,pr.y+.4,pr.z)
      stats.throws++; hitAny=true
    } else if (name==='enemyThrow'&&attack.payload) {
      const t=attack.payload, speed=16.5, aim=throwAim(p,attack.target,speed)
      t.state='thrown' // no longer grabbed: the hurl itself hurts
      damageEnemy(t,name,p)
      const dx=aim.x-t.x,dz=aim.z-t.z,d=Math.max(.01,Math.hypot(dx,dz))
      if (t.hp>0) {
        t.state='thrown'; t.bounced=false; t.spin+=t.hitSide*6
        t.vx=dx/d*speed; t.vz=dz/d*speed; t.vy=clamp(d*.24,2,4.4)
      }
      stats.enemyThrows++; hitAny=true
    } else if (name==='impactWeb') {
      // Gadget projectile: a glowing web charge that bursts on
      // contact (updateProjectiles), webbing the whole group.
      const speed=25, aim=throwAim(p,attack.target,speed)
      const mesh=new T.Mesh(new T.SphereGeometry(.17,12,10),
        new T.MeshBasicMaterial({color:0xbfe9ff}))
      mesh.frustumCulled=false
      mesh.position.set(p.x,p.y+1.45,p.z); group.add(mesh)
      const dx=aim.x-p.x,dz=aim.z-p.z,d=Math.max(.01,Math.hypot(dx,dz))
      projectiles.push({mesh,x:p.x,y:p.y+1.45,z:p.z,
        vx:dx/d*speed,vy:clamp((aim.y-p.y)*1.4+d*.16,1,6),vz:dz/d*speed,
        life:1.6})
      thump('gadget'); stats.gadgets++; hitAny=true
    } else if (name==='tripWeb') {
      hitAny=true // planted on the press (plantTrip); pose only here
    } else if ((name==='wallKick'||name==='ceilingDrop')&&attack.target?.hp>0) {
      const t=attack.target
      const d=Math.hypot(t.x-p.x,t.z-p.z)
      if (d<14&&Math.abs(t.y-p.y)<15) {
        // Yank them up to the boot, kick them back out into the street.
        strand(p.x,p.y+1.2,p.z,t.x,t.y+1.2,t.z,0xf4f7ff,.45); thump('web')
        t.x=p.x+Math.sin(motor.yaw)*1.5; t.z=p.z+Math.cos(motor.yaw)*1.5
        t.y=Math.max(t.y,p.y-.4)
        damageEnemy(t,name,p); hitAny=true
        const out=motor.action.wall
        const ox=out?out.x:Math.sin(motor.yaw), oz=out?out.z:Math.cos(motor.yaw)
        if (t.hp>0) {
          t.state='launched'; t.bounced=false
          t.vx=ox*10.5; t.vz=oz*10.5; t.vy=name==='ceilingDrop'?2:4.5
        }
        burst(t.x,t.y+1.2,t.z,24,4.4,0xffd9a0)
        if (name==='wallKick') {
          // Push off the wall after them, into the air combo.
          motor.velocity.x+=ox*6.5; motor.velocity.z+=oz*6.5
          motor.velocity.y=Math.max(motor.velocity.y,4.2)
        }
      }
    } else if (name==='webYank' && attack.target?.hp>0) {
      const t=attack.target, d=Math.hypot(t.x-p.x,t.z-p.z)
      if (d<16) {
        damageEnemy(t,name,p); hitAny=true
        // Land them in front of the player, not through them.
        const fx=Math.sin(aimYaw()), fz=Math.cos(aimYaw())
        t.vx=clamp((p.x+fx*1.7-t.x)*4.2,-16,16)
        t.vz=clamp((p.z+fz*1.7-t.z)*4.2,-16,16)
        t.vy=4.5; t.state='launched'; t.webbed=0
        strand(p.x,p.y+1.35,p.z,t.x,t.y+1.2,t.z)
      }
    } else {
      for (const e of enemies)
        if (e.hp>0 && inHitArc(name,p,aimYaw(),e)) { damageEnemy(e,name,p); hitAny=true }
      // Soft-lock magnetism: the locked target was steered/lunged
      // onto, so if they are inside reach and not behind the aim
      // they take the hit even at the arc's edge -- the press was
      // aimed at them. Wider in first person, where the fist's
      // exact arc is hardest to judge.
      if (!hitAny && attack.target?.hp>0) {
        const t=attack.target, dx=t.x-p.x, dz=t.z-p.z
        const d=Math.hypot(dx,dz)
        const reach=name==='webStrike'?3.6:a.range+(firstPerson()?1.15:.8)
        const dot=d>.01?(dx*Math.sin(aimYaw())+dz*Math.cos(aimYaw()))/d:1
        if (d<reach&&Math.abs(t.y-p.y)<2.8&&dot>-.25) {
          damageEnemy(t,name,p); hitAny=true
        }
      }
    }
    if (name==='groundPound') {
      shockwave(p.x,p.y,p.z,4.6,0xffd9a0)
      burst(p.x,p.y+.25,p.z,30,5,0xd8c8b0)
      shake=Math.max(shake,.8); kick=Math.max(kick,.7)
      thump('crash')
    }
    if (hitAny && !grounded) {
      // Air hits hang the player for the next juggle hit; the meteor
      // and air kick bounce back up, the uppercut keeps rising.
      motor.velocity.y = name==='meteor' ? Math.max(motor.velocity.y,5.2)
        : name==='airUpper' ? Math.max(motor.velocity.y,6)
        : name==='airKick' ? Math.max(motor.velocity.y,3.2)
        : Math.max(motor.velocity.y,2.1)
    }
    return hitAny
  }
  // Plant a trip-web line across the player's facing: device in the
  // middle, strands to both anchors, triggers on a crossing enemy.
  function plantTrip(p) {
    const fx=Math.sin(aimYaw()), fz=Math.cos(aimYaw())
    const cx=p.x+fx*1.6, cz=p.z+fz*1.6, cy=p.y
    const mine={x:cx,y:cy,z:cz,
      x1:cx-fz*1.7,z1:cz+fx*1.7,x2:cx+fz*1.7,z2:cz-fx*1.7,life:25}
    const g=new T.Group()
    const device=new T.Mesh(new T.BoxGeometry(.22,.14,.22),
      new T.MeshStandardMaterial({color:0x1d2c3a,roughness:.4,metalness:.5}))
    device.position.set(cx,cy+.1,cz); device.frustumCulled=false; g.add(device)
    const eye=new T.Mesh(new T.SphereGeometry(.045,8,8),
      new T.MeshBasicMaterial({color:0x57c8ff}))
    eye.position.set(cx,cy+.2,cz); eye.frustumCulled=false; g.add(eye)
    for (const [ax,az] of [[mine.x1,mine.z1],[mine.x2,mine.z2]]) {
      const len=Math.hypot(ax-cx,az-cz)
      const line=new T.Mesh(new T.CylinderGeometry(.014,.014,len,5,1,true),
        new T.MeshBasicMaterial({color:0xbfe9ff,transparent:true,opacity:.9,
          depthWrite:false}))
      line.position.set((cx+ax)/2,cy+.32,(cz+az)/2)
      tmpV.set(ax-cx,.24,az-cz).normalize()
      line.quaternion.setFromUnitVectors(UP,tmpV)
      line.frustumCulled=false; g.add(line)
      const anchor=new T.Mesh(new T.SphereGeometry(.07,8,8),
        new T.MeshBasicMaterial({color:0xf4f7ff}))
      anchor.position.set(ax,cy+.44,az); anchor.frustumCulled=false; g.add(anchor)
    }
    group.add(g); mine.mesh=g; mines.push(mine)
    thump('trip'); stats.trips++
    return mine
  }
  function before(dt,input,freeRoam) {
    if (!freeRoam) { pose.name=null; return }
    elapsed+=dt
    if (input.device) device=input.device
    const p=motor.position, mode=motor.action.mode
    const grounded=mode==='ground'||mode==='land'
    updateLock(p)
    // Crimes gather at street level ahead, whatever the player is
    // doing -- swinging over the city is when the marker matters.
    // Not while underground or inside, where the street spot is moot.
    if (!encounter && revealed) {
      spawnTimer-=dt
      if (spawnTimer<=0 && p.y>STREET_Y-4) spawnEncounter(p)
    }
    // Hit-stop is real: the player's own momentum bleeds off for
    // its few frames instead of skating through the frozen pose.
    if (hitStop>0) {
      const damp=Math.exp(-13*dt)
      motor.velocity.x*=damp; motor.velocity.z*=damp
    }
    if (input.attackDown) { buffered='attack'; bufferAge=0; tutFlags.attack=true }
    // Focus heal: spends 50 focus for 40 HP (the PS5 focus choice --
    // finisher or heal). Only spends if it lands. Crouch + heavy on
    // keyboard, and holding Web on every device (touch and gamepad
    // have no heavy button, so the heal was keyboard-only while the
    // guide promised it to touch). A held Web press has already
    // fired its shot on the edge; the hold itself was unbound.
    const tryHeal = () => {
      const restored=heal(40)
      if (restored>0) {
        focus-=50; healPose=.55; stats.heals++
        pose.name='heal'; pose.u=0
        burst(p.x,p.y+1.2,p.z,26,2.4,0x7dff9a)
        note='+'+Math.round(restored)+' HP — FOCUS HEAL'; noteTimer=1.8
        thump('web')
      } else { note='ALREADY AT FULL HEALTH'; noteTimer=1.4 }
    }
    if (input.heavyDown&&input.crouch&&grounded&&focus>=50&&!attack) tryHeal()
    else if (input.heavyDown) { buffered='heavy'; bufferAge=0 }
    webHeld = input.webShot ? webHeld+dt : 0
    if (!input.webShot) webHoldArmed = true
    if (webHoldArmed&&webHeld>=.45&&grounded&&focus>=50&&!attack) {
      webHoldArmed=false; tryHeal()
    }
    attackHeld = input.attack ? attackHeld+dt : 0
    if (!input.attack) holdArmed = true
    bufferAge+=dt; if (bufferAge>.38) buffered=null
    counterWindow=Math.max(0,counterWindow-dt)
    webCooldown-=dt; hurtCooldown-=dt
    if (input.webDown && webCooldown<=0) {
      webCooldown=.26; tutFlags.web=true; stats.webShots++
      const t=pickTarget(enemies,p,aimYaw(),26,
        {firstPerson:firstPerson(),sticky:lockedTarget})
      const tx=t?t.x:p.x+Math.sin(aimYaw())*18, ty=t?t.y+1.25:p.y+1.3, tz=t?t.z:p.z+Math.cos(aimYaw())*18
      strand(p.x,p.y+1.35,p.z,tx,ty,tz); thump('web')
      if (!attack) { pose.name='webShot'; pose.u=0 }
      if (t) {
        if (encounter) encounter.aggro=true
        // Webbing builds: normal kinds stick in one shot, shield and
        // brute need two/three (below threshold they are only slowed,
        // and a shield below threshold still blocks).
        if (t.state!=='grabbed') { addStyle('webShot'); comboTimer=Math.max(comboTimer,1.2) }
        t.webbed=Math.min(4,t.webbed+1.15); t.hp-=6; t.hitAge=0; t.flash=Math.max(t.flash,.6)
        const need=ENEMY_KINDS[t.kind].webNeed
        if (t.webbed>=need&&t.state!=='launched'&&t.state!=='down') {
          t.state='webbed'; t.windup=0
        }
        burst(t.x,t.y+1.2,t.z,18,2.2)
        if ((t.webbed>=need+1.6 || t.hp<=0) && t.state!=='down') {
          t.hp=0; t.state='down'; t.age=0; t.downAge=0; kills++
          combo++; comboTimer=3.2; focus=clamp(focus+5,0,100)
          burst(t.x,t.y+1,t.z,24,3.4)
        }
      }
    }
    const dodgePressed=!!input.dodge&&!prevDodge; prevDodge=!!input.dodge
    if (dodgePressed) {
      tutFlags.dodge=true; if (encounter) stats.dodges++
      // Graded by the strike clock: last-moment = perfect (long
      // slow-mo, counter, style), merely late = good, early = roll.
      let grade=null
      for (const e of enemies) {
        const dist=Math.hypot(e.x-p.x,e.z-p.z)
        const g=e.state==='windup' ? dodgeGrade(e.windup,dist,e.kind)
          : e.state==='charge'&&dist<4.5 ? 'perfect' : null
        if (g==='perfect') { grade='perfect'; break }
        if (g) grade='good'
      }
      if (grade) {
        const perfect=grade==='perfect'
        slowMo=perfect?1.3:.7; senseFlash=1
        counterWindow=perfect?1.3:.85
        focus=clamp(focus+(perfect?8:4),0,100)
        if (perfect) {
          stats.perfectDodges++; addStyle('perfectDodge')
          comboTimer=Math.max(comboTimer,2)
          shockwave(p.x,p.y,p.z,2.2,0xffd76a)
          burst(p.x,p.y+1.1,p.z,20,3,0xffd76a)
          note='PERFECT DODGE — COUNTER WITH '+btnLabel('attack',device).toUpperCase(); noteTimer=1.4
          thump('perfect')
        } else { note='DODGE — COUNTER WITH '+btnLabel('attack',device).toUpperCase(); noteTimer=1 }
      }
      // Dodge cancels attack recovery: flow out instead of waiting
      // (a held prop/enemy is dropped, not thrown).
      if (attack && attack.age>ATTACKS[attack.name].hit) {
        if (attack.name==='propThrow'&&attack.payload?.state==='held')
          attack.payload.state='idle'
        if (attack.name==='enemyThrow'&&attack.payload?.state==='grabbed')
          attack.payload.state='knockdown',attack.payload.stagger=.7
        attack=null; pose.name=null; pose.strike=0; pose.wind=0
      }
    }
    // Throws/gadgets are out of the core set: throwDown/gadgetDown/
    // tripDown are deliberately not read, whatever device sends them.
    // Attack choice reads the lock (what the crosshair/camera holds),
    // so a strafing player still web-strikes the enemy they see.
    const target=lockedTarget&&
      Math.hypot(lockedTarget.x-p.x,lockedTarget.z-p.z)<17?lockedTarget:null
    const ctxChoice={buffered,grounded,mode,speed:Math.hypot(motor.velocity.x,motor.velocity.z),
      vy:motor.velocity.y,dive:!!input.dive,crouch:!!input.crouch,focus,
      height:p.y-STREET_Y,counterWindow:counterWindow>0,
      wall:mode==='wall'&&!!motor.action.wall,
      ceiling:mode==='wall'&&!motor.action.wall,
      targetDist:target?Math.hypot(target.x-p.x,target.z-p.z):null,
      targetWebbed:!!target&&target.state==='webbed'}
    if (!attack && buffered) {
      const name=chooseAttack(ctxChoice)
      buffered=null
      if (name) { if (name==='counter') counterWindow=0; startAttack(name,p,input) }
    } else if (attack && attack.hitDone && canChain(attack.name,attack.age,hitStop)) {
      // Buffered press chains the combo; holding attack through the
      // strike launches (or finishes) instead -- the heavy move on
      // pads and touch, which have no heavy button.
      let next=null
      if (buffered) {
        next = buffered==='heavy'||counterWindow>0||mode==='wall'
          ? chooseAttack({...ctxChoice,buffered:counterWindow>0&&buffered==='attack'?'attack':buffered})
          : ATTACKS[attack.name].next
        // Combo steps respect where the body now is: air steps on
        // the ground restart the ground string and vice versa.
        if (grounded&&next?.startsWith('air')) next='jab'
        if (!grounded&&COMBO.includes(next)) next='airJab'
        if (next==='counter') counterWindow=0
        buffered=null
      } else if (attackHeld>.26 && grounded && holdArmed) {
        next=chooseAttack({...ctxChoice,buffered:'heavy'})
        attackHeld=0; holdArmed=false
      }
      if (next) startAttack(next,p,input)
    }
    if (attack) {
      const a=ATTACKS[attack.name]
      // Aim assist through the windup: the body tracks the locked
      // target and a melee lunge keeps closing on it, so movement
      // intent held through the press cannot rotate or drift the
      // strike off the enemy the player aimed at.
      if (!attack.hitDone&&attack.target?.hp>0) {
        steerToTarget(dt)
        const t=attack.target, dx=t.x-p.x, dz=t.z-p.z
        const d=Math.hypot(dx,dz)
        if (a.lunge>0&&d>a.range*.72&&d<a.range+3.4&&
            !NO_LUNGE.includes(attack.name)) {
          const along=(motor.velocity.x*dx+motor.velocity.z*dz)/Math.max(d,.01)
          const want=Math.min(a.lunge*(firstPerson()?1.3:1),
            (d-a.range*.62)*7.5)
          const top=Math.max(0,want-along)*Math.min(1,dt*14)
          motor.velocity.x+=dx/Math.max(d,.01)*top
          motor.velocity.z+=dz/Math.max(d,.01)*top
        }
      }
      if (hitStop>0) hitStop-=dt
      else attack.age+=dt*(slowMo>0?.8:1)
      // Root motion: drive velocity along the step direction so the
      // travelled distance tracks stepProfile (recoil, then surge
      // into contact). Perpendicular velocity is preserved; the
      // motor still owns collision, so steps cannot clip walls.
      if (attack.stepDist&&hitStop<=0) {
        const want=stepProfile(attack.name,attack.age)*attack.stepDist
        const speed=clamp((want-attack.stepDone)/Math.max(dt,.001),-4,15)
        attack.stepDone=want
        const along=motor.velocity.x*attack.stepX+
          motor.velocity.z*attack.stepZ
        motor.velocity.x+=(speed-along)*attack.stepX
        motor.velocity.z+=(speed-along)*attack.stepZ
      }
      if (attack.name==='groundPound' && !attack.hitDone) {
        // The pound lands when the player does, not on a timer:
        // wind up all the way down, strike on touchdown.
        if ((grounded && attack.age>.12) || attack.age>1.1) {
          attack.age=a.hit; attack.hitDone=true
          resolveHit(p,true)
        } else { pose.u=.4; pose.wind=1; pose.strike=0; pose.recover=0 }
      }
      if (attack.name==='webStrike' && !attack.hitDone) {
        // The strike lands on arrival, not on the nominal hit clock
        // (webStrikeArrived): from 17 m the zip needs ~.62 s, from
        // 4 m it is there in .1 s. The pose winds through the travel
        // and snaps at contact; a target that dodges the line still
        // resolves (and whiffs) at the timeout.
        const t=attack.target
        const dist=t&&t.hp>0?Math.hypot(t.x-p.x,t.z-p.z):Infinity
        if (webStrikeArrived(attack.age,dist)) {
          // Rebase onto the hit frame (as groundPound does) so the
          // recovery/chain window is the same however far the zip was.
          attack.age=a.hit; attack.hitDone=true
          resolveHit(p,grounded)
        } else {
          pose.u=clamp(attack.age/Math.max(a.dur,attack.age+.12),0,.92)
          Object.assign(pose,poseEnvelope(attack.name,pose.u))
        }
      }
      if ((attack.name!=='groundPound'&&attack.name!=='webStrike') ||
          attack.hitDone) {
        pose.u=clamp(attack.age/a.dur,0,1)
        Object.assign(pose,poseEnvelope(attack.name,pose.u))
      }
      if (!attack.hitDone && attack.name!=='groundPound' &&
          attack.name!=='webStrike' && attack.age>=a.hit) {
        attack.hitDone=true; resolveHit(p,grounded)
      }
      // A web-strike still travelling outlives its nominal duration;
      // it ends a recovery beat after contact (or the timeout).
      const over=attack.name==='webStrike'&&!attack.hitDone
        ? false : attack.age>=a.dur
      if (over) { attack=null; pose.name=null; pose.strike=0; pose.wind=0 }
    } else if (pose.name==='webShot') {
      pose.u+=dt/.34; Object.assign(pose,poseEnvelope('jab',clamp(pose.u,0,1)))
      pose.twist*=.8
      if (pose.u>=1) pose.name=null
    } else if (pose.name==='heal') {
      healPose-=dt; pose.u=clamp(1-healPose/.55,0,1)
      Object.assign(pose,poseEnvelope('webYank',pose.u))
      if (healPose<=0) pose.name=null
    }
    motor.action.combat=pose.name?pose:null
    comboTimer-=dt
    if (comboTimer<=0&&combo>0) {
      combo=0
      if (style>=1000) { note='STYLE '+styleRank(style)+' — '+
        style.toLocaleString()+' PTS'; noteTimer=Math.max(noteTimer,1.6) }
      style=0; rankShown='D'; recentMoves.length=0
    }
    lastMoveTimer=Math.max(0,lastMoveTimer-dt)
    slowMo=Math.max(0,slowMo-dt); senseFlash=Math.max(0,senseFlash-dt*1.6)
    shake=Math.max(0,shake-dt*2.7); kick=Math.max(0,kick-dt*4.2)
    noteTimer=Math.max(0,noteTimer-dt)
    if (hitMark && hitMark.style.opacity>0)
      hitMark.style.opacity=Math.max(0,hitMark.style.opacity-dt*7)
    if (sense) sense.style.opacity=senseFlash*(reducedShake()?.4:.9)
    // Tutorial: advance on the action, or after a while so a player
    // who already knows (or is busy surviving) is never stuck on it.
    if (tutActive()) {
      tutTimer+=dt
      const step=TUTORIAL_STEPS[tutStep]
      const done=
        step==='approach' ? encounter.aggro :
        step==='attack' ? tutFlags.attack&&combo>=2 :
        step==='dodge' ? tutFlags.dodge :
        step==='web' ? tutFlags.web :
        focus>=50&&tutTimer>5
      if (done||tutTimer>16) tutAdvance()
    }
  }
  // After the lens has placed the camera (expansion.frame): the
  // shake and forward kick that make a hit land, in both views.
  function frame() {
    if (!ctx.camera || (shake<.01 && kick<.01 && slowMo<.01)) return
    // Reduced shake: a quarter of the jitter, half the kick, no roll.
    const calm=reducedShake(), sh=shake*(calm?.25:1), kk=kick*(calm?.45:1)
    ctx.camera.position.x+=rand(-1,1)*sh*.09
    ctx.camera.position.y+=rand(-1,1)*sh*.08-kk*.05
    if (!calm) ctx.camera.rotation.z+=rand(-1,1)*sh*.02+kickSide*kk*.02+
      (slowMo>0?kickSide*Math.min(slowMo,1)*.012:0)
    ctx.camera.getWorldDirection(tmpV2)
    ctx.camera.position.addScaledVector(tmpV2,kk*.22)
    // Sideways shove along the camera's right, so a hook from the
    // left reads in first person exactly as it does in third.
    tmpV.set(tmpV2.z,0,-tmpV2.x).normalize()
    ctx.camera.position.addScaledVector(tmpV,kickSide*kk*.07)
  }
  const turnToward=(e,target,rate,edt)=>{
    let d=target-e.yaw
    while(d>Math.PI)d-=Math.PI*2
    while(d<-Math.PI)d+=Math.PI*2
    e.yaw+=d*Math.min(1,rate*edt)
  }
  // Thrown props, impact-web projectiles and trip mines. Runs on
  // the enemy clock (edt), so slow-mo slows the crate too.
  function updateThrowables(edt,p) {
    const groundY=encounter?.y ?? STREET_Y+.15
    for (const pr of props) {
      const ring=pr.mesh.userData.ring
      if (pr.state==='gone') {
        pr.respawn-=edt
        if (pr.respawn<=0&&encounter) {
          pr.state='idle'; pr.x=pr.homeX; pr.y=pr.homeY; pr.z=pr.homeZ
          pr.vx=pr.vy=pr.vz=0; pr.mesh.visible=true
          pr.mesh.rotation.set(0,rand(0,6.3),0)
          burst(pr.x,pr.y+.5,pr.z,10,1.8,0xffc46a)
        }
      } else if (pr.state==='held') {
        const fx=Math.sin(aimYaw()), fz=Math.cos(aimYaw())
        const tx=p.x+fx*.4, ty=p.y+2.12, tz=p.z+fz*.4
        const k=Math.min(1,14*edt)
        pr.x+=(tx-pr.x)*k; pr.y+=(ty-pr.y)*k; pr.z+=(tz-pr.z)*k
        pr.mesh.rotation.y+=edt*2.2
        if (Math.random()<.5)
          strand(p.x,p.y+1.6,p.z,pr.x,pr.y+.35,pr.z,0xf4f7ff,.12)
      } else if (pr.state==='thrown') {
        pr.vy-=17*edt
        pr.x+=pr.vx*edt; pr.y+=pr.vy*edt; pr.z+=pr.vz*edt
        pr.mesh.rotation.x+=pr.spin*edt
        pr.mesh.rotation.z+=pr.spin*.6*edt
        let hit=false
        for (const e of enemies) {
          if (e.hp<=0||e.state==='down'||e.state==='grabbed') continue
          if (Math.hypot(e.x-pr.x,e.z-pr.z)<1.2&&Math.abs(e.y+1-pr.y)<1.9) {
            hit=true; break
          }
        }
        if (hit||pr.y<=groundY+.25) {
          // Splash: the crate breaks over whoever is standing there.
          let any=false
          for (const e of enemies)
            if (e.hp>0&&e.state!=='down'&&e.state!=='grabbed'&&
                Math.hypot(e.x-pr.x,e.z-pr.z)<2.3&&Math.abs(e.y-pr.y)<2.6) {
              damageEnemy(e,'propThrow',p); any=true
            }
          burst(pr.x,Math.max(pr.y,groundY+.4),pr.z,30,4.6,0xffb35c)
          shockwave(pr.x,groundY,pr.z,2.6,0xffd9a0)
          thump('crash',0,clamp(-relativeBearing(aimYaw(),p,pr)*.6,-.85,.85))
          shake=Math.max(shake,any?.55:.3); kick=Math.max(kick,any?.5:.25)
          pr.state='gone'; pr.respawn=11; pr.mesh.visible=false
        }
      }
      if (pr.state!=='gone') {
        pr.mesh.position.set(pr.x,pr.y,pr.z)
        const near=pr.state==='idle'&&Math.hypot(pr.x-p.x,pr.z-p.z)<3.6
        if (ring) {
          ring.material.opacity+=((near?.95:.28)-ring.material.opacity)*
            Math.min(1,10*edt)
          const rs=near?1+Math.sin(elapsed*7)*.14:1
          ring.scale.set(rs,rs,1)
        }
      }
    }
    for (let i=projectiles.length-1;i>=0;i--) {
      const pr=projectiles[i]
      pr.life-=edt; pr.vy-=5.5*edt
      pr.x+=pr.vx*edt; pr.y+=pr.vy*edt; pr.z+=pr.vz*edt
      pr.mesh.position.set(pr.x,pr.y,pr.z)
      pr.mesh.scale.setScalar(1+Math.sin(elapsed*30)*.18)
      strand(pr.x-pr.vx*.03,pr.y-pr.vy*.03,pr.z-pr.vz*.03,
        pr.x,pr.y,pr.z,0xbfe9ff,.1)
      const contact=enemies.some(e=>e.hp>0&&e.state!=='down'&&
        e.state!=='grabbed'&&Math.hypot(e.x-pr.x,e.z-pr.z)<1.1&&
        Math.abs(e.y+1.1-pr.y)<1.8)
      if (contact||pr.y<=groundY+.15||pr.life<=0) {
        let hit=0
        for (const e of enemies) {
          if (e.hp<=0||e.state==='down'||e.state==='grabbed') continue
          const d=Math.hypot(e.x-pr.x,e.z-pr.z)
          if (d<gadgetStats().impact.radius&&Math.abs(e.y-pr.y)<3.2) {
            damageEnemy(e,'impactWeb',p); hit++
            e.webbed=Math.min(4.5,e.webbed+2.4)
            if (e.hp>0&&e.webbed>=ENEMY_KINDS[e.kind].webNeed&&
                !['launched','thrown','knockdown'].includes(e.state)) {
              e.state='webbed'; e.windup=0
            }
            const out=Math.max(d,.01)
            e.vx+=(e.x-pr.x)/out*4.5; e.vz+=(e.z-pr.z)/out*4.5
            burst(e.x,e.y+1.2,e.z,18,2.4,0xf4f7ff)
          }
        }
        burst(pr.x,Math.max(pr.y,groundY+.4),pr.z,36,5,0xbfe9ff)
        shockwave(pr.x,groundY,pr.z,gadgetStats().impact.radius,0xbfe9ff)
        thump('gadget',0,clamp(-relativeBearing(aimYaw(),p,pr)*.6,-.85,.85))
        shake=Math.max(shake,hit?.45:.2); kick=Math.max(kick,hit?.4:.15)
        if (hit>=2) slowMo=Math.max(slowMo,.16)
        group.remove(pr.mesh); pr.mesh.geometry.dispose()
        pr.mesh.material.dispose(); projectiles.splice(i,1)
      }
    }
    for (let i=mines.length-1;i>=0;i--) {
      const mine=mines[i]
      mine.life-=edt
      const victim=enemies.find(e=>tripTrigger(e,mine,gadgetStats().trip.radius))
      if (victim) {
        // Yanked to the line, webbed and put on the floor.
        strand(mine.x,mine.y+.3,mine.z,victim.x,victim.y+1,victim.z,
          0xbfe9ff,.5)
        damageEnemy(victim,'tripWeb',p)
        victim.webbed=Math.min(4.5,victim.webbed+2.2)
        if (victim.hp>0) {
          victim.state='knockdown'; victim.stagger=1.15; victim.downAge=0
          victim.vx+=(mine.x-victim.x)*2.2; victim.vz+=(mine.z-victim.z)*2.2
        }
        burst(mine.x,mine.y+.5,mine.z,28,3.6,0xbfe9ff)
        shockwave(mine.x,mine.y,mine.z,2.4,0xbfe9ff)
        thump('trip',0,clamp(-relativeBearing(aimYaw(),p,mine)*.6,-.85,.85))
        mine.life=0
      }
      if (mine.life<=0) {
        group.remove(mine.mesh)
        mine.mesh.traverse(o=>{ o.geometry?.dispose(); o.material?.dispose() })
        mines.splice(i,1)
      }
    }
  }
  function step(dt,p,freeRoam) {
    if (!freeRoam) return
    const edt=dt*(slowMo>0?.3:1)*(hitStop>0?.12:1)
    let alive=0, nearest=null, nearestDist=Infinity
    // Post-motor aim assist: the motor re-faced the body toward
    // movement intent this tick; bring it back onto the lock so the
    // rendered strike and the next hit frame agree with the aim.
    if (attack&&!attack.hitDone) steerToTarget(dt)
    if (encounter) {
      encounter.age+=dt
      const centreDist=Math.hypot(encounter.x-p.x,encounter.z-p.z)
      encounter.centreDist=centreDist
      if (!encounter.aggro && (centreDist<20 ||
          enemies.some(e=>e.hp>0&&Math.hypot(e.x-p.x,e.z-p.z)<13)))
        encounter.aggro=true
      // Leash release: leave the turf and the gang lets go and
      // walks home -- they defend the crime area, they do not
      // chase a swinging player across the city.
      if (encounter.aggro && centreDist>LEASH.release) {
        encounter.away+=dt
        if (encounter.away>2.5) {
          encounter.aggro=false; encounter.away=0; lockedTarget=null
          if (elapsed-leashNoteAt>20) {
            leashNoteAt=elapsed
            note='THE GANG HOLDS ITS TURF — BACK TO THE MARKER'
            noteTimer=2.6
          }
        }
      } else encounter.away=0
      if (encounter.age>300) {
        note='THE GANG GOT AWAY'; noteTimer=3.5; clearEncounter(true)
      }
    }
    // Attack tokens: at most two melee windups and one gunner at
    // once, however big the group -- pressure without a dogpile.
    let meleeTokens=0, gunnerTokens=0
    for (const e of enemies) {
      if (e.hp<=0) continue
      if (e.kind==='gunner') { if (e.state==='windup') gunnerTokens++ }
      else if (e.state==='windup'||e.state==='charge') meleeTokens++
    }
    slotTimer-=edt
    if (encounter?.aggro&&slotTimer<=0) {
      slotTimer=.8; assignSlots(enemies,p,aimYaw())
    }
    const playerSpeed=Math.hypot(motor.velocity.x,motor.velocity.z)
    const dodged=()=>slowMo>0||counterWindow>0||
      attack?.name==='counter'||attack?.name==='finisher'
    function startWindup(e,name,dist) {
      const atk=ENEMY_ATTACKS[name]
      e.state='windup'; e.attackName=name
      e.windup=e.windupTotal=atk.windup
      if (e.kind==='gunner') gunnerTokens++; else meleeTokens++
      e.tellHeavy=atk.heavy
      if (e.tell) { e.tell.material.color.setHex(atk.heavy?0xff2233:0xffc46a)
        if (senseTex) e.tell.material.map=atk.heavy?senseTexHeavy:senseTex }
      if (e.tellRing) e.tellRing.material.color.setHex(atk.heavy?0xff3040:0xffc46a)
      if (dist<24) thump('tell',atk.pitch,clamp(-relativeBearing(aimYaw(),p,e)*.6,-.85,.85))
      // Attacker behind the player: spider-sense vignette warns.
      const rel=Math.abs(relativeBearing(aimYaw(),p,e))
      if (rel>2.2&&dist<9) senseFlash=Math.max(senseFlash,.55)
    }
    function resolveStrike(e,dist,dx,dz) {
      const atk=ENEMY_ATTACKS[e.attackName]
      e.state='recover'; e.stagger=atk.recover
      e.cooldown=atk.recover+rand(.45,1.1)
      const facing=dist<.01||(dx*Math.sin(e.yaw)+dz*Math.cos(e.yaw))/dist>
        (e.attackName==='slam'?-1:.3)
      const inArc=e.attackName==='shot'||atk.arc>=6.3||facing
      if (dist<atk.reach&&Math.abs(p.y-e.y)<3&&inArc&&!dodged()&&
          hurtCooldown<=0&&
          !(e.kind==='gunner'&&playerSpeed>13)) {
        hurtCooldown=.55
        hurt(atk.dmg,'combat')
        shake=Math.max(shake,e.attackName==='slam'?.55:.35)
        kick=Math.max(kick,.3)
      }
      if (e.kind==='gunner')
        strand(e.x,e.y+1.45,e.z,p.x+rand(-.4,.4),p.y+1.2,p.z+rand(-.4,.4),0xffc46a,.16)
      if (e.attackName==='slam') {
        shockwave(e.x,e.y,e.z,3.6,0xffd9a0)
        burst(e.x,e.y+.25,e.z,24,4.4,0xd8c8b0)
        shake=Math.max(shake,.4); thump('hit')
      }
      if (e.attackName==='bat') thump('whoosh')
    }
    for (const e of enemies) {
      e.age+=edt; e.phase+=edt*7; e.flash=Math.max(0,e.flash-edt*5)
      e.hitAge=(e.hitAge??9)+edt
      e.gaitPhase+=edt*gaitRate(e.speedNow||0,e.height||1.72)
      if (e.state!=='webbed') e.webbed=Math.max(0,e.webbed-edt*.55)
      if (elapsed-e.poiseAt>2.5&&e.hp>0)
        e.poise=Math.min(e.poiseMax,e.poise+edt*16)
      e.spin*=Math.exp(-3.2*edt); e.yaw+=e.spin*edt
      const dx=p.x-e.x,dz=p.z-e.z,dist=Math.hypot(dx,dz)
      if (e.hp>0 && dist<nearestDist) { nearestDist=dist; nearest=e }
      const groundY=encounter?.y ?? STREET_Y+.15
      const stats=ENEMY_KINDS[e.kind]
      const slide=Math.exp(-(e.state==='stagger'||e.state==='knockdown'||e.state==='down'?3.1:5.5)*edt)
      e.speedNow=0
      if (e.state==='grabbed') {
        // Held overhead for the throw (before() started enemyThrow).
        const fx=Math.sin(aimYaw()), fz=Math.cos(aimYaw())
        e.x=p.x+fx*.45; e.z=p.z+fz*.45; e.y=p.y+2.02
        e.vx=e.vy=e.vz=0; e.yaw=aimYaw()+Math.PI/2
        poseFigure(e.fig,'hitHeavy',e.phase,1)
      } else if (e.state==='thrown') {
        e.vy-=16.5*edt
        e.x+=e.vx*edt; e.y+=e.vy*edt; e.z+=e.vz*edt
        e.spin+=e.hitSide*7*edt
        poseFigure(e.fig,'hitHeavy',e.hitAge,1,e.hitSide)
        // Body as projectile: bowling into the group hurts everyone.
        if (!e.thrownHit) for (const o of enemies) {
          if (o===e||o.hp<=0||o.state==='down'||o.state==='grabbed') continue
          if (Math.hypot(o.x-e.x,o.z-e.z)<1.3&&Math.abs(o.y-e.y)<2.6) {
            e.thrownHit=true
            damageEnemy(o,'enemyThrow',p)
            burst(e.x,e.y+1,e.z,26,4.4,0xffb35c); thump('crash')
            shake=Math.max(shake,.5); kick=Math.max(kick,.45)
            break
          }
        }
        if (e.y<=groundY&&e.vy<0) {
          e.y=groundY; e.state=e.hp>0?'knockdown':'down'
          e.stagger=1.1; e.downAge=0; e.thrownHit=false
          burst(e.x,e.y+.25,e.z,22,3.8,0xd8c8b0); thump('crash')
          shockwave(e.x,e.y,e.z,2.8,0xffd9a0)
          for (const o of enemies)
            if (o!==e&&o.hp>0&&Math.hypot(o.x-e.x,o.z-e.z)<2.1)
              damageEnemy(o,'enemyThrow',p)
        }
      } else if (e.state==='down') {
        e.downAge+=edt
        e.vx*=slide;e.vz*=slide;e.x+=e.vx*edt;e.z+=e.vz*edt
        e.y=Math.max(groundY,e.y+e.vy*edt); e.vy-=18*edt
        poseFigure(e.fig,'down',e.downAge,1)
      } else if (e.state==='launched') {
        // Air juggles hang: gravity eases while the player is up
        // there hitting them, so the combo can actually continue.
        const hang=motor.position.y>groundY+1.2&&comboTimer>0
        e.vy-=(hang?8.5:15.5)*edt
        e.x+=e.vx*edt;e.y+=e.vy*edt;e.z+=e.vz*edt
        e.vx*=.99;e.vz*=.99
        if (e.y<=groundY&&e.vy<0) {
          e.y=groundY
          if (e.vy<-6.5&&!e.bounced) { // ragdoll-ish ground bounce
            e.bounced=true; e.vy=-e.vy*.34; e.vx*=.55; e.vz*=.55
            e.spin+=e.hitSide*2.2
            burst(e.x,e.y+.2,e.z,14,2.6,0xd8c8b0); thump('hit')
          } else {
            e.state='knockdown'; e.stagger=.95; e.downAge=0
            burst(e.x,e.y+.2,e.z,10,2,0xd8c8b0)
          }
        }
        poseFigure(e.fig,'hitHeavy',e.hitAge,1,e.hitSide)
      } else if (e.state==='knockdown') {
        e.downAge+=edt; e.stagger-=edt
        e.vx*=slide;e.vz*=slide;e.x+=e.vx*edt;e.z+=e.vz*edt
        poseFigure(e.fig,'knockdown',e.downAge,1)
        if (e.stagger<=0) { e.state='getup'; e.stagger=.55 }
      } else if (e.state==='getup') {
        e.stagger-=edt
        poseFigure(e.fig,'getup',1-Math.max(0,e.stagger)/.55,1)
        if (e.stagger<=0) { e.state='chase'; e.cooldown=Math.max(e.cooldown,.45) }
      } else if (e.state==='webbed') {
        // Stuck long enough to yank/throw/finish: a single shot
        // holds a brawler ~1s, built-up webbing holds heavies longer.
        e.webbed-=edt*.22; poseFigure(e.fig,'webbed',e.phase,1)
        if (e.webbed<stats.webNeed) e.state='chase'
      } else if (e.state==='stagger'||e.state==='flinch') {
        e.stagger-=edt; e.x+=e.vx*edt;e.z+=e.vz*edt
        e.vx*=slide;e.vz*=slide
        // Hit reaction snaps on the hit clock (hitAge), twisting
        // away from the blow side, then settles -- not a held pose.
        poseFigure(e.fig,e.state==='flinch'?'flinch':'hit',e.hitAge,
          clamp(1.15-e.hitAge*1.7,.3,1),e.hitSide)
        if (e.stagger<=0) e.state='chase'
      } else if (!encounter?.aggro) {
        // Milling at the crime spot until the player closes in:
        // the gang holds its corner instead of hunting the city.
        const hx=e.homeX-e.x, hz=e.homeZ-e.z, hd=Math.hypot(hx,hz)
        if (hd>.4) {
          e.yaw=Math.atan2(hx,hz)
          e.x+=hx/hd*1.1*edt; e.z+=hz/hd*1.1*edt; e.speedNow=1.1
          poseFigure(e.fig,'walk',e.gaitPhase,.6)
        } else {
          e.yaw+=Math.sin(elapsed*.4+e.phase)*edt*.5
          poseFigure(e.fig,e.kind==='shield'?'shieldBlock':'fight',e.phase,.7)
        }
      } else {
        e.cooldown-=edt
        const slow=1-.45*Math.min(1,e.webbed/stats.webNeed)
        if (e.state==='windup') {
          turnToward(e,Math.atan2(dx,dz),e.kind==='gunner'?3.2:2.2,edt)
          e.windup-=edt
          const atk=ENEMY_ATTACKS[e.attackName]
          const u=clamp(1-e.windup/e.windupTotal,0,1)
          poseFigure(e.fig,e.attackName==='charge'?'bruteSlam':atk.pose,
            e.attackName==='charge'?u*.58:u,1)
          if (e.kind==='gunner') {
            // Aim laser settles onto the player as the shot nears.
            const wob=(1-u)*1.4
            strand(e.x,e.y+1.45,e.z,
              p.x+Math.sin(elapsed*17+e.phase)*wob,p.y+1.2,
              p.z+Math.cos(elapsed*15+e.phase)*wob,0xff3040,.07)
          }
          if (e.windup<=0) {
            if (e.attackName==='charge') {
              e.state='charge'; e.stagger=.62; e.chargeHit=false
              const d=Math.max(dist,.01)
              e.chargeVx=dx/d*11.5; e.chargeVz=dz/d*11.5
              e.yaw=Math.atan2(dx,dz); thump('whoosh')
            } else resolveStrike(e,dist,dx,dz)
          }
        } else if (e.state==='charge') {
          e.stagger-=edt
          e.x+=e.chargeVx*edt; e.z+=e.chargeVz*edt; e.speedNow=11.5
          poseFigure(e.fig,'charge',e.gaitPhase,1)
          if (!e.chargeHit&&dist<1.6&&Math.abs(p.y-e.y)<2.6&&!dodged()&&
              hurtCooldown<=0) {
            e.chargeHit=true; hurtCooldown=.6
            hurt(ENEMY_ATTACKS.charge.dmg,'combat')
            shake=Math.max(shake,.6); kick=Math.max(kick,.45)
          }
          if (e.stagger<=0) { // whiffed charge: long punish window
            e.state='recover'; e.stagger=1.15; e.cooldown=1.9
            burst(e.x,e.y+.2,e.z,12,2.4,0xd8c8b0)
          }
        } else if (e.state==='recover') {
          turnToward(e,Math.atan2(dx,dz),2.4,edt)
          e.stagger-=edt
          const atk=ENEMY_ATTACKS[e.attackName]
          if (atk&&e.stagger>atk.recover-.16)
            poseFigure(e.fig,atk.pose,1,1) // strike follow-through
          else poseFigure(e.fig,e.kind==='shield'?'shieldBlock':'fight',e.phase,.65)
          if (e.stagger<=0) e.state='chase'
        } else {
          // Group AI: hold a ring slot around the player (front pair,
          // flankers, back), waiters circle at ring radius, only
          // token holders step in and wind up. Gunners hold their band.
          const entering=e.state==='enter'&&dist>=11
          e.state=entering?'enter':'chase'
          // Leash: nobody starts a windup from outside the crime
          // area or at a player who has left it.
          const eCentre=encounter?Math.hypot(e.x-encounter.x,e.z-encounter.z):0
          const onTurf=!encounter||(eCentre<LEASH.hard&&
            (encounter.centreDist??0)<LEASH.release)
          const canAttack=onTurf&&e.cooldown<=0&&Math.abs(p.y-e.y)<3.2&&
            (e.kind==='gunner'?gunnerTokens<1:meleeTokens<2)
          let tx,tz,speed=stats.speed*slow,facePlayer=dist<7
          if (encounter&&eCentre>LEASH.hard) {
            // Knocked/thrown/charged out of the area: run home
            // first, fight after. (Launched/thrown bodies land
            // where physics puts them; the walk back is the leash.)
            tx=e.homeX; tz=e.homeZ; speed=6.2*slow; facePlayer=false
          } else if (entering||dist>26) {
            tx=p.x; tz=p.z; speed=6.4*slow; facePlayer=false
          } else if (e.kind==='gunner') {
            const ang=aimYaw()+e.slot
            tx=p.x+Math.sin(ang)*12; tz=p.z+Math.cos(ang)*12
            if (dist<7) { tx=e.x-dx/Math.max(dist,.01)*6; tz=e.z-dz/Math.max(dist,.01)*6 }
            speed=(dist>17?5.2:3.6)*slow
          } else {
            const ang=aimYaw()+e.slot
            const radius=canAttack?stats.reach*.92:stats.ring
            tx=p.x+Math.sin(ang)*radius; tz=p.z+Math.cos(ang)*radius
            speed=(dist>14?5.6:stats.speed)*slow
          }
          // Slot/chase targets clamp to the soft leash circle: a
          // player kiting at the edge gets fought at the boundary,
          // not followed out of the crime area.
          if (encounter&&eCentre<=LEASH.hard) {
            const c=clampToLeash(tx,tz,encounter,LEASH.soft)
            tx=c.x; tz=c.z
          }
          const mx=tx-e.x,mz=tz-e.z,md=Math.hypot(mx,mz)
          const moving=md>.35
          if (moving) {
            const sp=Math.min(speed,md*3.2)
            e.x+=mx/md*sp*edt; e.z+=mz/md*sp*edt; e.speedNow=sp
            if (!facePlayer) turnToward(e,Math.atan2(mx,mz),7,edt)
          }
          if (facePlayer) turnToward(e,Math.atan2(dx,dz),6,edt)
          // Stride amplitude follows pace too (streetlife's rule):
          // creeping into a slot is short steps, not a full march.
          poseFigure(e.fig,
            moving?'walk':e.kind==='shield'?'shieldBlock':'fight',
            moving?e.gaitPhase:e.phase,
            moving?Math.min(.95,.3+e.speedNow*.16):1)
          // Attack decisions.
          if (canAttack&&!entering) {
            if (e.kind==='brute'&&dist>5.5&&dist<11.5&&e.cooldown<=0)
              startWindup(e,'charge',dist)
            else if (e.kind==='gunner'&&dist>6.5&&dist<17.5)
              startWindup(e,'shot',dist)
            else if (e.kind!=='gunner'&&dist<=stats.reach)
              startWindup(e,kindAttack(e.kind,Math.random()),dist)
          }
        }
      }
      if (e.hp>0) alive++
      if (e.bar) { const f=Math.max(0,e.hp/e.maxHp)
        const barW=firstPerson()?.8:.68
        e.bar.scale.x=barW*f; e.bar.scale.y=firstPerson()?.075:.055
        e.barBg.scale.set(barW+.04,firstPerson()?.12:.09,1)
        e.bar.position.x=-(barW-barW*f)/2
        e.bar.material.color.setHex(e.flash>.4?0xffffff:
          e.poise<e.poiseMax*.35?0xff9a3c:0xff3b4e)
        e.bar.visible=e.barBg.visible=e.hp>0&&dist<70 }
      const winding=e.state==='windup'
      if (e.tell) {
        e.tell.visible=winding
        if (winding) {
          const u=1-e.windup/e.windupTotal
          const s=(.38+u*.3+Math.sin(elapsed*26)*.04)*
            (firstPerson()?1.2:1)*(e.tellHeavy?1.18:1)
          e.tell.scale.set(s,s,1)
        }
      }
      if (e.tellRing) {
        e.tellRing.visible=winding
        if (winding) {
          const k=Math.max(0,e.windup/e.windupTotal)
          e.tellRing.position.set(e.x,groundY+.08,e.z)
          const s=.6+k*1.7
          e.tellRing.scale.set(s,s,1)
          e.tellRing.material.opacity=(.35+.55*(1-k))*(firstPerson()?1.25:1)
        }
      }
      // Ragdoll-ish tilt from knockback velocity, easing upright.
      const fwd=(e.vx*Math.sin(e.yaw)+e.vz*Math.cos(e.yaw))
      const side=(e.vx*Math.cos(e.yaw)-e.vz*Math.sin(e.yaw))
      const airborne=['launched','down','knockdown'].includes(e.state)
      e.tiltX+=((airborne?clamp(-fwd*.045,-.42,.42):0)-e.tiltX)*Math.min(1,9*edt)
      e.tiltZ+=((airborne?clamp(side*.045,-.42,.42):
        e.flash*.12*e.hitSide)-e.tiltZ)*Math.min(1,9*edt)
      e.fig.group.position.set(e.x,e.y,e.z)
      e.fig.group.rotation.set(e.tiltX,e.yaw,e.tiltZ)
      e.fig.group.visible=dist<170
      const det=dist<46; if(det!==e.detailShown){e.detailShown=det;e.fig.setDetail(det)}
      const s=(winding?1+Math.sin(elapsed*28)*.02:1)+e.flash*.04
      // Pulse around the figure's own height/build scale -- a flat
      // setScalar here silently shrank every brute to brawler size.
      if (e.baseScale) e.fig.group.scale.copy(e.baseScale).multiplyScalar(s)
      else e.fig.group.scale.setScalar(s)
    }
    // Separation so the group does not stack into one body.
    for (let i=0;i<enemies.length;i++) for (let j=i+1;j<enemies.length;j++) {
      const a=enemies[i],b=enemies[j],dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)
      // Standing bodies separate; launched/down/knockdown bodies
      // land where physics put them and are not shoved apart.
      if (['grabbed','thrown','launched','down','knockdown','getup']
          .includes(a.state)||['grabbed','thrown','launched','down',
          'knockdown','getup'].includes(b.state)) continue
      if (d>0&&d<1.05){const push=(1.05-d)*.5;a.x-=dx/d*push;a.z-=dz/d*push;b.x+=dx/d*push;b.z+=dz/d*push}
    }
    updateThrowables(edt,p)
    let particlesLive=false
    for (let i=0;i<P;i++) if (pLife[i]>0) {
      particlesLive=true
      pLife[i]-=dt; pVel[i*3+1]-=7*dt
      pPos[i*3]+=pVel[i*3]*dt;pPos[i*3+1]+=pVel[i*3+1]*dt;pPos[i*3+2]+=pVel[i*3+2]*dt
      if (pLife[i]<=0) pPos[i*3+1]=-999
    }
    if (particlesLive) {
      pGeo.attributes.position.needsUpdate=true
      pGeo.attributes.color.needsUpdate=true
    }
    for (const s of strands) if (s.life>0){
      s.life-=dt; s.mesh.material.opacity=Math.max(0,s.life/.3)*.95
      if (s.life<=0) s.mesh.visible=false
    }
    for (const r of rings) if (r.life>0) {
      r.life-=dt
      const k=1-Math.max(0,r.life)/.45
      r.mesh.scale.setScalar(.4+k*r.max)
      r.mesh.material.opacity=(1-k)*.85
      if (r.life<=0) r.mesh.visible=false
    }
    if (encounter) {
      const pulse=.075+Math.sin(elapsed*3.2)*.03
      beacon.material.opacity=encounter.aggro?pulse*.45:pulse
      const rs=1+Math.sin(elapsed*3.2)*.12
      beaconRing.scale.set(rs,rs,1)
      beaconRing.material.opacity=encounter.aggro?.22:.8
    }
    if (lockMark) {
      const t=lockedTarget
      lockMark.visible=!!(t&&t.hp>0&&encounter?.aggro)
      if (lockMark.visible) {
        const s=(firstPerson()?.46:.34)*(1+Math.sin(elapsed*6)*.08)
        lockMark.scale.set(s,s,1)
        lockMark.position.set(t.x,t.y+2.42,t.z)
      }
    }
    ctx.combatDanger=encounter?{x:encounter.x,z:encounter.z}:null
    if (encounter&&alive===0&&encounter.aggro) {
      if (encounter.wave+1<encounter.waves.length) {
        // Breather, then reinforcements run in; wave pays focus.
        encounter.waveTimer+=dt
        if (encounter.waveTimer>1.4) {
          encounter.waveTimer=0
          focus=clamp(focus+8,0,100)
          spawnWave(encounter.wave+1,true)
          note='WAVE '+(encounter.wave+1)+' — REINFORCEMENTS (+8 FOCUS)'
          noteTimer=3
          thump('tell',300)
        }
      } else {
        const reward=encounter.reward, name=encounter.name
        const stopped={type:encounter.type,name,x:encounter.x,z:encounter.z,
          styleScore:encounterStyle,styleRank:styleRank(encounterStyle)}
        crimesStopped++
        // First crime done: the tutorial has had its chance.
        if (tutStep<TUTORIAL_STEPS.length) {
          tutStep=TUTORIAL_STEPS.length; settings?.set?.('combatTutorial',true)
        }
        clearEncounter()
        focus=clamp(focus+reward,0,100)
        const xpAward = onCrimeStopped ? onCrimeStopped(stopped) : null
        note=name.toUpperCase()+' STOPPED ✓ +'+reward+' FOCUS'+
          (xpAward?.xp?' · +'+xpAward.xp+' XP':'')+
          (encounterStyle>0?' · STYLE '+styleRank(encounterStyle)+
            ' ('+encounterStyle.toLocaleString()+' PTS)':'')
        noteTimer=4.5
      }
    }
    if (hud) {
      const show=revealed&&(!!encounter||combo>0||focus>0||noteTimer>0)
      hud.style.display=show?'':'none'
      // First person: bigger plate, clear of the hands at the bottom.
      const fp=firstPerson()
      const hudKey=fp+'/'+device
      if (hud._fp!==hudKey) { hud._fp=hudKey
        hud.style.fontSize=fp?'16px':'13px'
        // On touch the plate sits above the button cluster, never
        // under a thumb; in FP it clears the hands.
        hud.style.bottom=device==='touch'?'282px':fp?'110px':'62px'
        hud.style.background=fp?'rgba(10,10,18,.72)':'rgba(10,10,18,.55)'
      }
      if (hudText) {
        let text=''
        const pips=(n,max)=>'●'.repeat(n)+'○'.repeat(Math.max(0,max-n))
        const styleLine=style>0?
          `STYLE ${styleRank(style)} · ${style.toLocaleString()} PTS`+
          (combo>1?` · x${combo}`:'')+
          (lastMoveTimer>0&&lastMove?' · '+lastMove:''):''
        if (counterWindow>0) text='PERFECT DODGE — COUNTER WITH '+
          (device==='touch'?'ATTACK':device==='gamepad'?'X':'J')+
          (styleLine?'\n'+styleLine:'')
        else if (encounter) {
          const queued=encounter.waves.slice(encounter.wave+1)
            .reduce((n,w)=>n+w.length,0)
          // Core controls, named for the device in use. Nothing
          // else is bound, so nothing else is advertised.
          const atkBtn=device==='touch'?'ATTACK':device==='gamepad'?'X':'J'
          const webBtn=device==='touch'?'WEB':device==='gamepad'?'RB':'K'
          const dodgeBtn=device==='touch'?'DODGE':device==='gamepad'?'L-STICK':'Z'
          const prompt=nearest?.state==='webbed'&&nearestDist>2.6
            ? atkBtn+' WEB-STRIKE IN — WEBBED TAKES +50%' : ''
          text=`${encounter.name.toUpperCase()} · WAVE ${encounter.wave+1}/${encounter.waves.length}`+
            ` · ${Math.round(nearestDist===Infinity?0:nearestDist)}m · ${alive+queued} LEFT`+
            (styleLine?'\n'+styleLine:combo>1?`\nx${combo} COMBO`:'')+
            `\n${atkBtn} COMBO · HOLD LAUNCH · ${webBtn} WEB · ${dodgeBtn} DODGE`+
            (prompt?'\n'+prompt:'')+
            (tutActive()?'\n★ '+tutorialText(TUTORIAL_STEPS[tutStep],device):'')+
            (noteTimer>0?'\n'+note:'')+
            (focus>=100?'\nFINISHER READY — '+btnLabel('heavy',device).toUpperCase():
              focus>=50?'\nHOLD '+btnLabel('web',device).toUpperCase()+
                ' TO HEAL (50 FOCUS)':'')
        } else if (noteTimer>0) text=note+(styleLine?'\n'+styleLine:'')
        else if (combo>1) text=styleLine||`x${combo} COMBO`
        if (text!==hudText.textContent) hudText.textContent=text
      }
      if (hudArrow) {
        if (encounter&&nearest) {
          ctx.camera?.getWorldDirection(tmpV2)
          const camYaw=ctx.camera?Math.atan2(tmpV2.x,tmpV2.z):aimYaw()
          const rel=relativeBearing(camYaw,p,nearest)
          hudArrow.style.transform=`rotate(${rel-Math.PI/2}rad)`
          hudArrow.style.opacity=nearestDist>7?1:.25
        } else hudArrow.style.opacity=0
      }
      if (focusBar) focusBar.style.width=focus+'%'
    }
  }
  return {before,step,frame,enemies,pose,props,mines,projectiles,stats,
    get combo(){return combo},get focus(){return focus},
    get style(){return style},get styleBest(){return styleBest},
    get encounterStyle(){return encounterStyle},
    get rank(){return styleRank(style)},
    get lastMove(){return lastMove},
    get slowMo(){return slowMo},
    get charges(){return {...charges}},
    get gadgetStats(){return gadgetStats()},
    // Level-up: hand back full charges at the new maximum.
    refillGadgets(){ const g=gadgetStats()
      charges.impact=g.impact.max; charges.trip=g.trip.max },
    get encounter(){return encounter},get kills(){return kills},
    get crimesStopped(){return crimesStopped},
    get counterWindow(){return counterWindow},
    get shake(){return shake},get kick(){return kick},
    get reducedShake(){return reducedShake()},
    get tutorial(){return tutStep<TUTORIAL_STEPS.length
      ? {step:TUTORIAL_STEPS[tutStep],index:tutStep,
         text:tutorialText(TUTORIAL_STEPS[tutStep],device)} : null},
    get attack(){return attack},
    get lockedTarget(){return lockedTarget},
    get aimYaw(){return aimYaw()},
    get note(){return note},
    set revealed(v){ revealed=!!v },
    spawnNow(spot,crime){ if(!encounter) spawnEncounter(motor.position,spot,crime) },
    clear:()=>clearEncounter()}
}

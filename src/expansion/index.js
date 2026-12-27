import * as T from 'three'
import {expansionSettings,densityScale} from './settings.js'
import {createHealth, fallDamage, impactDamage, carDamage, deathFeedback, MAX_HEALTH} from './health.js'
import {createDamageArcs, lowHealthOpacity, sourceWorldAngle,
  LOW_HEALTH_FRACTION} from './damage-feedback.js'
import {createFallWarning} from './fall-warning.js'
import {createHelicopter, helicopterImpact, rotorWashForce} from './helicopter.js'
import {createAtmosphere} from './atmosphere.js'
import {createStreetLife} from './streetlife.js'
import {createParkour} from './parkour.js'
import {createInteriors} from './interiors.js'
import {createSubway} from './subway.js'
import {createLandmarks,SUNSET_LANDMARKS} from './landmarks.js'
import {createCombat,lensAimYaw} from './combat.js'
import {createProgress} from './progress.js'
import {setMapPlaces, createHelicopterMarkerPublisher, STREET_Y} from '../map-places.js'
import {undergroundAt} from './subway-zones.js'
import {rigLight} from '../render/light-rig.js'

// Free-roam expansion systems that sit beside the motor rather than inside
// it: health/damage/death, the helicopter, weather, day/night,
// pedestrians, interiors, and native-traffic reactions (no expansion
// cars). Races and multiplayer are left alone: these only act in free roam.
export async function createExpansion(ctx,{motor,lens=null,routes,respawn,summit,tick=async()=>{}}) {
  const settings = expansionSettings
  const health = createHealth()
  // Lights for standard-material props (helicopter, interiors, people).
  // The city's custom shaders ignore these; atmosphere moves them.
  const hemi = rigLight(ctx,'hemi',()=>new T.HemisphereLight(),l=>{
    l.color.set(0xbfd4ff); l.groundColor.set(0x4a3b32); l.intensity=.85 })
  const sunLight = rigLight(ctx,'dir',()=>new T.DirectionalLight(),l=>{
    l.color.set(0xffe3c0); l.intensity=1.6 })
  sunLight.position.copy(ctx.u.sun.value).multiplyScalar(500)
  ctx.scene.add(hemi,sunLight)

  const helicopter = await createHelicopter(ctx,tick); await tick('helicopter')
  const atmosphere = createAtmosphere(ctx,settings,{hemi,sunLight}); await tick('atmosphere')
  const streetLife = createStreetLife(ctx,{motor,settings}); await tick('streetlife')
  const parkour = createParkour(ctx,{motor}); await tick('parkour')
  const interiors = await createInteriors(ctx,{motor,respawn,settings,tick}); await tick('interiors')
  const subway = await createSubway(ctx,{motor,settings,tick,respawn,
    hurt:(amount,kind,source) => hurt(amount,kind,source),
    kill:(kind,source) => kill(kind,source)})
  await tick('subway')
  const landmarks = createLandmarks(ctx,{motor}); await tick('landmarks')
  // Progression: XP/levels from crimes + style, gadget upgrades,
  // backpacks, photo spots and the district tracker. Level-ups hand
  // back full gadget charges at the new maximum.
  let combatRef = null
  const progress = createProgress(ctx,{motor,
    onLevelUp:()=>combatRef?.refillGadgets()})
  await tick('progression')
  const combat = createCombat(ctx,{motor,settings,
    // Soft lock reads the camera aim (FP crosshair / TP camera),
    // not the body yaw the motor turns toward movement intent.
    aim:lens?()=>lensAimYaw(lens.yaw):null,
    wrists:()=>ctx.actor?.wrists,
    hurt:(a,k,source)=>hurt(a,k,source),
    heal:amount=>settings.health&&freeRoam()&&!health.dead?health.heal(amount):0,
    onCrimeStopped:info=>progress.crimeStopped(info),
    gadgets:base=>progress.gadgetStats(base)})
  combatRef = combat
  combat.revealed=false; await tick('combat')
  // Mark explorable landmarks (at their street doors) and subway
  // entrances on the minimap and big map, so they are easy to travel
  // to; the atlas pick-to-travel does the moving.
  const places = [
    ...interiors.buildings.map(b => ({name:b.name+' · '+b.room,kind:'building',
      x:b.street.x,y:b.street.y ?? STREET_Y,z:b.street.z,
      door:b.entry?.streetDoor,entry:b.entry})),
    ...subway.entrances.map(e => ({
      name:e.kind === 'station' ? e.name+' station · ride trains' : 'Emergency exit',
      kind:e.kind === 'station' ? 'subway' : 'exit',x:e.x,y:STREET_Y+.15,z:e.z})),
    // The five explorable landmarks are marked above at their street
    // doors; the rest of the skyline keeps its landmark markers.
    ...(ctx.island ? [] : SUNSET_LANDMARKS.filter(l => !l.explorable).map(l => ({
      name:l.name,kind:'landmark',x:l.x,y:STREET_Y,z:l.z})))
  ]
  setMapPlaces(places)
  // The fleet on both maps too: a live H marker per present ship,
  // republished on a throttle from before() below (map-places.js).
  // Published once now so the maps are right before the first tick,
  // and so a city rebuild clears any marker the last city left.
  const publishHelicopters = createHelicopterMarkerPublisher()
  publishHelicopters(helicopter.state,0)
  let lastInput = {}
  const freeRoam = () => !routes || routes.state === 'idle'
  // Native traffic only — no expansion cars. Sunset's fleet positions
  // are wrapped in island/traffic/react.js and read the player/density/
  // honk published here; Manhattan's native car colliders get the same
  // reaction as a holdback offset in streetLife.offsetNativeCars.
  ctx.streetLifeTraffic ??= {player:null,density:1,honk:null}
  ctx.streetLifeTraffic.honk = streetLife.honk
  const moversBefore = ctx.movers
  const moversOut = [] // reused: geometry.update copies synchronously
  ctx.movers = (t,p) => {
    moversOut.length = 0
    for (const sh of streetLife.offsetNativeCars(
      moversBefore ? moversBefore(t,p) : [],t,freeRoam() ? p : null))
      moversOut.push(sh)
    for (const sh of helicopter.shapes(t)) moversOut.push(sh)
    for (const sh of interiors.shapes(p)) moversOut.push(sh)
    for (const sh of subway.shapes(p)) moversOut.push(sh)
    return moversOut
  }
  ctx.swingAnchor = (origin,aim) => freeRoam() ? helicopter.swingAnchor(origin,aim) : null

  // HUD: health bar, damage vignette and a little blood on death/rotor,
  // plus directional damage arcs, the persistent low-health cue and
  // the predicted fall-damage warning (damage-feedback.js and
  // fall-warning.js own the math; this owns the DOM).
  let hud = null, bar = null, hudLabel = null, flash = null
  let damageEl = null, lowCue = null, arcSegs = []
  let fallCue = null, fallPill = null
  let note = null, noteTitle = null, noteSub = null
  if (typeof document !== 'undefined') {
    hud = document.createElement('div')
    hud.id = 'expansion-health'
    hud.setAttribute('aria-hidden','true')
    // Hidden until the game is fully loaded and the title transition
    // has finished (revealHealth): it must not sit over the title screen.
    hud.style.cssText = 'display:none;position:fixed;left:18px;bottom:18px;z-index:6;width:min(240px,42vw);'+
      'font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.14em;color:#fff;'+
      'text-shadow:0 1px 4px #0009;pointer-events:none'
    hud.innerHTML = '<div>HEALTH</div><div style="height:9px;margin-top:4px;'+
      'background:#000a;border:1px solid #fff8;border-radius:99px;overflow:hidden">'+
      '<i style="display:block;height:100%;width:100%;background:linear-gradient(90deg,#e01b2f,#ff7a59);'+
      'border-radius:99px;transition:width .18s"></i></div>'
    bar = hud.querySelector('i')
    hudLabel = hud.querySelector('div')
    flash = document.createElement('div')
    flash.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none;opacity:0;'+
      'background:radial-gradient(ellipse at center,transparent 42%,rgba(150,0,12,.55) 100%)'
    // Directional arcs + low-health vignette under one wrapper, so
    // pause / hide-HUD step them back with the health plate
    // (controls.css names #expansion-damage beside #expansion-health).
    damageEl = document.createElement('div')
    damageEl.id = 'expansion-damage'
    damageEl.setAttribute('aria-hidden','true')
    damageEl.style.cssText = 'display:none;position:fixed;inset:0;z-index:5;pointer-events:none'
    lowCue = document.createElement('div')
    lowCue.style.cssText = 'position:absolute;inset:0;opacity:0;'+
      'background:radial-gradient(ellipse at center,transparent 46%,'+
      'rgba(140,0,10,.38) 78%,rgba(90,0,8,.72) 100%)'
    // Arc ring centred on the screen; each segment is a conic wedge
    // at the top of the ring, masked to a band and rotated to the
    // hit's screen bearing. A fixed pool of four, reused per hit --
    // no DOM churn in a brawl.
    const ring = document.createElement('div')
    ring.style.cssText = 'position:absolute;left:50%;top:50%;'+
      'width:min(46vmin,340px);aspect-ratio:1;transform:translate(-50%,-50%)'
    for (let i = 0; i < 4; i++) {
      const seg = document.createElement('div')
      seg.style.cssText = 'position:absolute;inset:0;opacity:0;visibility:hidden;'+
        'background:conic-gradient(from -34deg,transparent 0deg,'+
        'rgba(255,45,55,0) 6deg,rgba(255,45,55,.95) 34deg,'+
        'rgba(255,45,55,0) 62deg,transparent 68deg);'+
        '-webkit-mask:radial-gradient(closest-side,transparent 76%,#000 81%,#000 95%,transparent 100%);'+
        'mask:radial-gradient(closest-side,transparent 76%,#000 81%,#000 95%,transparent 100%);'+
        'filter:drop-shadow(0 0 6px rgba(255,0,20,.75))'
      seg._paint = ''
      ring.append(seg)
      arcSegs.push(seg)
    }
    // Predicted fall warning: amber rising from the bottom edge --
    // the ground is the threat, and amber keeps it distinct from the
    // red damage flash / low-health vignette -- plus a named pill so
    // the cue never reads by colour alone. Inside damageEl, so pause
    // and hide-HUD step it back with the rest of the damage HUD.
    fallCue = document.createElement('div')
    fallCue.style.cssText = 'position:absolute;inset:0;opacity:0;'+
      'background:linear-gradient(to top,rgba(255,122,0,.62) 0%,'+
      'rgba(255,140,0,.26) 12%,transparent 30%)'
    fallPill = document.createElement('div')
    fallPill.style.cssText = 'position:absolute;left:50%;'+
      'bottom:clamp(140px,22vh,200px);transform:translate(-50%,8px);'+
      'opacity:0;padding:6px 14px;border-radius:99px;'+
      'background:rgba(62,26,0,.78);border:1px solid rgba(255,170,60,.9);'+
      'font:800 12px/1.2 system-ui,sans-serif;letter-spacing:.18em;'+
      'color:#ffd9a0;text-shadow:0 1px 4px #0009;white-space:nowrap'
    fallPill._paint = ''
    fallPill._label = ''
    damageEl.append(lowCue,fallCue,ring,fallPill)
    note = document.createElement('div')
    note.style.cssText = 'position:fixed;inset:0;z-index:7;display:grid;place-items:center;'+
      'align-content:center;gap:10px;text-align:center;'+
      'pointer-events:none;opacity:0;font:800 clamp(24px,5vw,52px)/1.1 system-ui,sans-serif;'+
      'letter-spacing:.08em;color:#fff;text-shadow:0 3px 18px #900c'
    noteTitle = document.createElement('div')
    noteSub = document.createElement('div')
    noteSub.style.cssText = 'font:600 clamp(14px,2vw,19px)/1.3 system-ui,sans-serif;'+
      'letter-spacing:.04em;color:#fffd'
    note.append(noteTitle,noteSub)
    document.body.append(flash,damageEl,hud,note)
  }

  let loaded = false
  let prevMode = 'ground', prevSpeed = 0, hurtCooldown = 0, carCooldown = 0, prevPos = null
  let deadFor = 0, flashLevel = 0, bloodLevel = 0, prevFramePos = null
  let cueTime = 0, lowShown = false
  const prevVel = {x:0,z:0} // last frame's horizontal velocity (impact direction)
  const damageArcs = createDamageArcs()
  const fallWarning = createFallWarning()
  const nearby = []

  // source: where the hit came from -- {x,z} world position,
  // {worldAngle}, or {screenAngle} for directionless hits (a fall
  // points at the bottom of the ring: the ground). Optional: a
  // caller with no source still gets the symmetric flash, no arc.
  function showDamage(amount, lethal=false, source=null) {
    flashLevel = Math.min(1,flashLevel+.25+amount/70)
    if (lethal || amount > 24) bloodLevel = Math.min(1,bloodLevel+.55)
    damageArcs.hit({amount,lethal,
      worldAngle:sourceWorldAngle(motor.position,source),
      screenAngle:source?.screenAngle ?? null})
  }
  // Death note: cause + respawn guidance. Shown from both death
  // paths -- lethal hurt() (fall/combat/car/...) and direct kill()
  // (rotor/train). Lethal hurt used to show nothing: kill() early-
  // returns once health.dead, and the after() fallback tested
  // !note.style.opacity, which is false for the string '0'.
  function showDeath(kind) {
    if (!note) return
    const feedback = deathFeedback(kind)
    noteTitle.textContent = feedback.title
    noteSub.textContent = feedback.guidance
    note.style.opacity = 1
  }
  function hurt(amount, kind, source=null) {
    if (!settings.health || !freeRoam() || health.dead) return 0
    const dealt = health.hurt(amount,kind)
    if (dealt) showDamage(dealt,health.dead,source)
    if (health.dead) showDeath(kind)
    return dealt
  }
  function kill(kind, source=null) {
    if (!settings.health || !freeRoam() || health.dead) return
    health.kill(kind)
    showDamage(100,true,source)
    bloodLevel = 1
    showDeath(kind)
  }
  function nearestRoof() {
    const p = motor.position
    const shapes = motor.geo.query(p.x-110,p.z-110,p.x+110,p.z+110,nearby)
    let best = null, bestScore = Infinity
    for (const s of shapes) {
      if (s.dynamic || !s.roof || !s.player || s.tag !== 'building') continue
      const top = s.maxY
      if (top < 12 || top > 300) continue
      const score = Math.hypot(s.x-p.x,s.z-p.z)+Math.abs(top-p.y)*.35
      if (score < bestScore) { bestScore = score; best = {x:s.x,y:top+.12,z:s.z} }
    }
    return best
  }
  function revive() {
    health.revive()
    deadFor = 0
    bloodLevel = 0
    damageArcs.clear()
    fallWarning.clear()
    if (note) note.style.opacity = 0
    const roof = nearestRoof()
    if (roof) respawn([roof.x,roof.y,roof.z],motor.yaw)
    else summit()
  }

  function before(t,dt,input) {
    // Copy: parkour.before may consume grip/jump for crawl/vault, but
    // interiors (inspection) and subway (boarding) still need the press.
    Object.assign(lastInput,input)
    atmosphere.step(dt)
    combat.before(dt,input,freeRoam() && !health.dead)
    if (freeRoam()) parkour.before(dt,input)
    helicopter.update(t,motor.position)
    publishHelicopters(helicopter.state,t)
    if (health.dead && settings.health && freeRoam()) {
      input.grip = input.gripDown = false
      motor.velocity.set(0,0,0)
    }
  }

  function after(t,dt) {
    const action = motor.action, p = motor.position
    // Respawn/teleport (R to summit, death, elevator): clear pose state
    // and restore health so the character spawns upright and whole.
    if (prevPos && Math.hypot(p.x-prevPos.x,p.y-prevPos.y,p.z-prevPos.z) > 60 && freeRoam()) {
      parkour.reset()
      if (!health.dead) health.revive()
      flashLevel = bloodLevel = 0
      damageArcs.clear()
      fallWarning.clear()
      if (note) note.style.opacity = 0
    }
    prevFramePos ??= {x:0,y:0,z:0}
    const hadPrev = !!prevPos
    if (prevPos) { prevFramePos.x=prevPos.x; prevFramePos.y=prevPos.y; prevFramePos.z=prevPos.z }
    prevPos ??= {x:0,y:0,z:0}; prevPos.x=p.x; prevPos.y=p.y; prevPos.z=p.z
    hurtCooldown -= dt; carCooldown -= dt
    if (settings.health && freeRoam() && !health.dead) {
      // Landing / splash. The source is below, not in any compass
      // direction: the arc pins to the bottom of the ring.
      if (action.mode === 'land' && prevMode !== 'land')
        hurt(fallDamage(action.impact,action.landSpeed),'fall',
          {screenAngle:Math.PI})
      if (action.mode === 'swim' && prevMode !== 'swim')
        hurt(fallDamage(action.impact*.72,0)*.6,'water',
          {screenAngle:Math.PI})
      // A hard stop against a building or the ground. The wall was
      // in the direction of travel before the stop (prevVel); a
      // near-vertical stop is a ground hit and points down instead.
      const speed = motor.velocity.length()
      if (hurtCooldown <= 0 && prevSpeed-speed > 15 && prevSpeed > 25 &&
          (action.mode === 'wall' || action.mode === 'land' || action.mode === 'air')) {
        const source = Math.hypot(prevVel.x,prevVel.z) > 3 ?
          {worldAngle:Math.atan2(prevVel.x,prevVel.z)} :
          {screenAngle:Math.PI}
        if (hurt(impactDamage(prevSpeed-speed),'building',source))
          hurtCooldown = .8
      }
      // Cars: overlapping a moving car at speed hurts and shoves.
      if (carCooldown <= 0) {
        const shapes = motor.geo.query(p.x-4,p.z-4,p.x+4,p.z+4,nearby,p.y-1,p.y+2.4)
        for (const s of shapes) {
          if (!s.dynamic || s.tag !== 'car') continue
          if (!motor.geo.overlap(s,p.x,p.z,.42)) continue
          if (p.y > s.maxY-.25) continue // standing/riding on it
          const rel = Math.hypot(motor.velocity.x-(s.vx||0),motor.velocity.z-(s.vz||0))
          const dealt = hurt(carDamage(rel),'car',{x:s.x,z:s.z})
          if (dealt) {
            motor.velocity.x += (s.vx||0)*.55+(p.x-s.x)*1.4
            motor.velocity.z += (s.vz||0)*.55+(p.z-s.z)*1.4
            motor.velocity.y = Math.max(motor.velocity.y,5)
            carCooldown = 1
          }
          break
        }
      }
      // Helicopter rotor is lethal; the body damages and pushes away.
      const heli = helicopter.state
      const impact = helicopterImpact(p,heli,motor.velocity,hadPrev?prevFramePos:null)
      if (impact?.lethal) kill(impact.kind,impact.source)
      else if (impact && hurtCooldown <= 0) {
        if (hurt(impact.damage,'helicopter',impact.source)) {
          motor.velocity.x += impact.push.x
          motor.velocity.y += impact.push.y
          motor.velocity.z += impact.push.z
          hurtCooldown = .8
        }
      }
      // Safety net for any death path that skipped the note.
      if (health.dead && note && note.style.opacity !== '1')
        showDeath(health.lastKind || 'impact')
    }
    // Rotor wash: bounded downwash/outwash acceleration (physical,
    // not damage, so it applies with health off). Grounded players
    // get the outward stagger only — no downward shove into the
    // deck to trip fall/land handling. dt capped so a tab-switch
    // hitch cannot turn one frame into an impulse.
    if (freeRoam() && !health.dead) {
      const wash = rotorWashForce(p,helicopter.state)
      if (wash) {
        const wdt = Math.min(Math.max(dt,0),1/20)
        motor.velocity.x += wash.x*wdt
        motor.velocity.z += wash.z*wdt
        if (action.mode !== 'ground' && action.mode !== 'land')
          motor.velocity.y += wash.y*wdt
      }
    }
    if (freeRoam()) parkour.after(dt,lastInput)
    if (freeRoam()) {
      const tp = ctx.streetLifeTraffic.player ??= {x:0,y:0,z:0,vy:0}
      tp.x=p.x; tp.y=p.y; tp.z=p.z; tp.vy=motor.velocity.y
    } else ctx.streetLifeTraffic.player = null
    ctx.streetLifeTraffic.density = densityScale(settings.traffic)
    streetLife.step(dt,p,action)
    interiors.step(dt,p,action,lastInput,atmosphere.current.lamp)
    if (freeRoam()) subway.step(dt,p,action,lastInput)
    landmarks.step(dt,p,atmosphere.current.lamp)
    combat.step(dt,p,freeRoam())
    progress.step(dt,p,freeRoam() && !health.dead)
    health.step(dt)
    if (health.dead && settings.health && freeRoam()) {
      deadFor += dt
      motor.velocity.set(0,0,0)
      if (deadFor > 1.35) revive()
    } else deadFor = 0
    prevMode = action.mode
    prevSpeed = motor.velocity.length()
    prevVel.x = motor.velocity.x; prevVel.z = motor.velocity.z
    // HUD paint.
    flashLevel = Math.max(0,flashLevel-dt*1.5)
    bloodLevel = Math.max(0,bloodLevel-dt*.22)
    damageArcs.step(dt)
    cueTime += Math.max(0,dt)
    if (hud) {
      const on = loaded && settings.health && freeRoam()
      hud.style.display = on ? '' : 'none'
      const hpPct = Math.round(health.hp/MAX_HEALTH*100)
      if (bar && bar._hp !== hpPct) { bar._hp = hpPct; bar.style.width = hpPct+'%' }
      if (flash) flash.style.opacity = Math.min(1,flashLevel+bloodLevel*.75)
      // Low health: persistent vignette (never decays while HP stays
      // low, unlike the flash above) plus a named plate, so the cue
      // reads even where the vignette is subtle. Label/bar change
      // only on the threshold crossing, not per frame.
      const low = on && health.hp > 0 &&
        health.hp <= MAX_HEALTH*LOW_HEALTH_FRACTION
      if (low !== lowShown) {
        lowShown = low
        if (hudLabel) hudLabel.textContent = low ? 'HEALTH · LOW' : 'HEALTH'
        if (bar) bar.style.filter = low ? 'brightness(1.4) saturate(1.35)' : ''
      }
      if (damageEl) {
        damageEl.style.display = on ? '' : 'none'
        if (on) {
          if (lowCue) lowCue.style.opacity = lowHealthOpacity(
            health.hp,cueTime,
            {max:MAX_HEALTH,reduced:settings.reducedShake})
          // Predicted fall damage (fall-warning.js): ballistic from
          // the motor's velocity and clearance, gated to the last
          // ~second before touchdown. A committed ground pound /
          // meteor is suppressed there; health off, races and death
          // clear it here. Pulse quickens with severity; reduced
          // shake gets the same cue steady, as low health does.
          if (!health.dead) fallWarning.step(dt,{
            mode:action.mode, anchored:!!action.anchor,
            committed:combat.attack?.name === 'groundPound' ||
              combat.attack?.name === 'meteor',
            velocity:motor.velocity, clearance:action.clearance,
            dive:!!action.dive, wet:!!action.wetTouch, hp:health.hp})
          else fallWarning.clear()
          if (fallCue && fallPill) {
            const level = fallWarning.level
            const pulse = settings.reducedShake ? 1 :
              .84+.16*Math.sin(cueTime*(5+11*level))
            const label = fallWarning.label
            const paint = level ?
              label+'/'+(level*pulse).toFixed(3) : ''
            if (fallPill._paint !== paint) {
              fallPill._paint = paint
              fallCue.style.opacity = level*.92*pulse
              fallPill.style.opacity =
                Math.min(1,Math.max(0,(level-.18)/.25))
              fallPill.style.transform =
                'translate(-50%,'+((1-level)*8).toFixed(1)+'px)'
              if (fallPill._label !== label) {
                fallPill._label = label
                fallPill.textContent = label
                const lethal = label === 'LETHAL FALL'
                fallPill.style.background = lethal ?
                  'rgba(72,4,10,.82)' : 'rgba(62,26,0,.78)'
                fallPill.style.borderColor = lethal ?
                  'rgba(255,70,80,.95)' : 'rgba(255,170,60,.9)'
                fallPill.style.color = lethal ? '#ffb3ba' : '#ffd9a0'
                fallCue.style.background = lethal ?
                  'linear-gradient(to top,rgba(224,27,47,.62) 0%,'+
                  'rgba(224,27,47,.26) 12%,transparent 30%)' :
                  'linear-gradient(to top,rgba(255,122,0,.62) 0%,'+
                  'rgba(255,140,0,.26) 12%,transparent 30%)'
              }
            }
          }
          // Arcs re-project against the live camera aim (the same
          // yaw combat locks with), so they track their source as
          // the player turns. Style writes only on visible change.
          const camYaw = lens ? lensAimYaw(lens.yaw) : motor.yaw
          const view = damageArcs.view(camYaw)
          arcSegs.forEach((seg,i) => {
            const arc = view[i]
            const paint = arc ?
              arc.angle.toFixed(3)+'/'+arc.opacity.toFixed(3) : ''
            if (seg._paint === paint) return
            seg._paint = paint
            if (arc) {
              seg.style.visibility = 'visible'
              seg.style.opacity = arc.opacity
              seg.style.transform = 'rotate('+arc.angle+'rad)'
            } else {
              seg.style.visibility = 'hidden'
              seg.style.opacity = 0
            }
          })
        } else fallWarning.clear()
      }
    }
  }

  // Sheltered = inside a landmark room (interiors.step sets b.inside)
  // or below street level in the subway volume (the depth condition
  // matters: the zone rectangle also covers the street above it, as
  // in subway.step/body). Atmosphere fades precipitation out there
  // instead of raining through the ceiling.
  const frame = () => {
    const p = motor.position
    const sheltered = interiors.buildings.some(b => b.inside) ||
      (p.y < STREET_Y-1.2 && undergroundAt(p))
    const a = atmosphere.frame(ctx.camera,sheltered ? 1 : 0)
    parkour.frame(); combat.frame(); return a
  }
  // Fully loaded (and the title transition done): the health bar may show.
  function revealHealth() {
    loaded = true
    combat.revealed = true
    progress.revealed = true
    if (hud) hud.style.display = settings.health && freeRoam() ? '' : 'none'
  }
  const api = {settings,health,helicopter,atmosphere,streetLife,parkour,interiors,subway,landmarks,combat,progress,places,before,after,frame,freeRoam,revealHealth,fallWarning,
    hurt,kill,revive,lights:{hemi,sunLight}}
  ctx.expansion = api
  return api
}

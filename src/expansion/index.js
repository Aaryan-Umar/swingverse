import * as T from 'three'
import {expansionSettings,densityScale} from './settings.js'
import {createHealth, fallDamage, impactDamage, carDamage, MAX_HEALTH} from './health.js'
import {createHelicopter, helicopterImpact} from './helicopter.js'
import {createAtmosphere} from './atmosphere.js'
import {createStreetLife} from './streetlife.js'
import {createParkour} from './parkour.js'
import {createInteriors} from './interiors.js'
import {createSubway} from './subway.js'
import {createLandmarks,SUNSET_LANDMARKS} from './landmarks.js'
import {createCombat,lensAimYaw} from './combat.js'
import {createProgress} from './progress.js'
import {setMapPlaces, STREET_Y} from '../map-places.js'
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
    hurt:(amount,kind) => hurt(amount,kind),kill:kind => kill(kind)})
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
    hurt:(a,k)=>hurt(a,k),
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

  // HUD: health bar, damage vignette and a little blood on death/rotor.
  let hud = null, bar = null, flash = null, note = null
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
    flash = document.createElement('div')
    flash.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none;opacity:0;'+
      'background:radial-gradient(ellipse at center,transparent 42%,rgba(150,0,12,.55) 100%)'
    note = document.createElement('div')
    note.style.cssText = 'position:fixed;inset:0;z-index:7;display:grid;place-items:center;'+
      'pointer-events:none;opacity:0;font:800 clamp(24px,5vw,52px)/1.1 system-ui,sans-serif;'+
      'letter-spacing:.08em;color:#fff;text-shadow:0 3px 18px #900c'
    document.body.append(flash,hud,note)
  }

  let loaded = false
  let prevMode = 'ground', prevSpeed = 0, hurtCooldown = 0, carCooldown = 0, prevPos = null
  let deadFor = 0, flashLevel = 0, bloodLevel = 0, prevFramePos = null
  const nearby = []

  function showDamage(amount, lethal=false) {
    flashLevel = Math.min(1,flashLevel+.25+amount/70)
    if (lethal || amount > 24) bloodLevel = Math.min(1,bloodLevel+.55)
  }
  function hurt(amount, kind) {
    if (!settings.health || !freeRoam() || health.dead) return 0
    const dealt = health.hurt(amount,kind)
    if (dealt) showDamage(dealt,health.dead)
    return dealt
  }
  function kill(kind) {
    if (!settings.health || !freeRoam() || health.dead) return
    health.kill(kind)
    showDamage(100,true)
    bloodLevel = 1
    if (note) {
      note.textContent = kind === 'rotor' ? 'ROTOR KILL' : 'WASTED'
      note.style.opacity = 1
    }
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
      if (note) note.style.opacity = 0
    }
    prevFramePos ??= {x:0,y:0,z:0}
    const hadPrev = !!prevPos
    if (prevPos) { prevFramePos.x=prevPos.x; prevFramePos.y=prevPos.y; prevFramePos.z=prevPos.z }
    prevPos ??= {x:0,y:0,z:0}; prevPos.x=p.x; prevPos.y=p.y; prevPos.z=p.z
    hurtCooldown -= dt; carCooldown -= dt
    if (settings.health && freeRoam() && !health.dead) {
      // Landing / splash.
      if (action.mode === 'land' && prevMode !== 'land')
        hurt(fallDamage(action.impact,action.landSpeed),'fall')
      if (action.mode === 'swim' && prevMode !== 'swim')
        hurt(fallDamage(action.impact*.72,0)*.6,'water')
      // A hard stop against a building or the ground.
      const speed = motor.velocity.length()
      if (hurtCooldown <= 0 && prevSpeed-speed > 15 && prevSpeed > 25 &&
          (action.mode === 'wall' || action.mode === 'land' || action.mode === 'air')) {
        if (hurt(impactDamage(prevSpeed-speed),'building')) hurtCooldown = .8
      }
      // Cars: overlapping a moving car at speed hurts and shoves.
      if (carCooldown <= 0) {
        const shapes = motor.geo.query(p.x-4,p.z-4,p.x+4,p.z+4,nearby,p.y-1,p.y+2.4)
        for (const s of shapes) {
          if (!s.dynamic || s.tag !== 'car') continue
          if (!motor.geo.overlap(s,p.x,p.z,.42)) continue
          if (p.y > s.maxY-.25) continue // standing/riding on it
          const rel = Math.hypot(motor.velocity.x-(s.vx||0),motor.velocity.z-(s.vz||0))
          const dealt = hurt(carDamage(rel),'car')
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
      if (impact?.lethal) kill(impact.kind)
      else if (impact && hurtCooldown <= 0) {
        if (hurt(impact.damage,'helicopter')) {
          motor.velocity.x += impact.push.x
          motor.velocity.y += impact.push.y
          motor.velocity.z += impact.push.z
          hurtCooldown = .8
        }
      }
      if (health.dead && !note?.style.opacity) kill(health.lastKind || 'impact')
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
    // HUD paint.
    flashLevel = Math.max(0,flashLevel-dt*1.5)
    bloodLevel = Math.max(0,bloodLevel-dt*.22)
    if (hud) {
      const on = loaded && settings.health && freeRoam()
      hud.style.display = on ? '' : 'none'
      const hpPct = Math.round(health.hp/MAX_HEALTH*100)
      if (bar && bar._hp !== hpPct) { bar._hp = hpPct; bar.style.width = hpPct+'%' }
      if (flash) flash.style.opacity = Math.min(1,flashLevel+bloodLevel*.75)
    }
  }

  const frame = () => { const a = atmosphere.frame(ctx.camera); parkour.frame(); combat.frame(); return a }
  // Fully loaded (and the title transition done): the health bar may show.
  function revealHealth() {
    loaded = true
    combat.revealed = true
    progress.revealed = true
    if (hud) hud.style.display = settings.health && freeRoam() ? '' : 'none'
  }
  const api = {settings,health,helicopter,atmosphere,streetLife,parkour,interiors,subway,landmarks,combat,progress,places,before,after,frame,freeRoam,revealHealth,
    hurt,kill,revive,lights:{hemi,sunLight}}
  ctx.expansion = api
  return api
}

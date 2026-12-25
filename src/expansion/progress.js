import * as T from 'three'
import {createProgression,collectiblesFor,districtAt,
  DISTRICT_COMPLETE_XP} from '../progression.js'
import {setDynamicMapPlace,STREET_Y} from '../map-places.js'
import {releaseStatic,releaseTexture} from '../render/release.js'

// Progression in the world: backpacks glowing on rooftops, photo
// spots ringed on roofs, the level/XP HUD, award toasts and the
// district banner. The numbers live in ../progression.js; this is
// placement, meshes and prompts. Collectibles snap onto the nearest
// real roof to their seeded spot when the city is built (motor.geo),
// so they are always somewhere a swing can land; with no roof near,
// they sit at street level rather than floating.

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))

function glowTexture() {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(32,32,2,32,32,32)
  grad.addColorStop(0,'rgba(255,255,255,.95)')
  grad.addColorStop(.35,'rgba(255,214,120,.55)')
  grad.addColorStop(1,'rgba(255,214,120,0)')
  g.fillStyle = grad; g.fillRect(0,0,64,64)
  const tex = new T.CanvasTexture(c)
  releaseTexture(tex)
  return tex
}

// A little backpack: body, front pocket, flap and handle, webbed to
// the roof with a pale strand. Basic materials + a glow sprite so it
// reads at swing speed without adding lights.
function backpackMesh(glow) {
  const group = new T.Group()
  const red = new T.MeshStandardMaterial({color:0xc01622,roughness:.7})
  const dark = new T.MeshStandardMaterial({color:0x23232e,roughness:.85})
  const body = new T.Mesh(new T.BoxGeometry(.52,.68,.34),red)
  body.position.y = .36
  const pocket = new T.Mesh(new T.BoxGeometry(.36,.34,.1),dark)
  pocket.position.set(0,.3,.2)
  const flap = new T.Mesh(new T.BoxGeometry(.54,.16,.36),dark)
  flap.position.y = .72
  const handle = new T.Mesh(new T.TorusGeometry(.13,.035,6,14,Math.PI),dark)
  handle.position.y = .8
  const strapL = new T.Mesh(new T.TorusGeometry(.2,.04,6,14),dark)
  strapL.position.set(-.16,.42,-.2)
  const strapR = strapL.clone(); strapR.position.x = .16
  group.add(body,pocket,flap,handle,strapL,strapR)
  if (glow) {
    const sprite = new T.Sprite(new T.SpriteMaterial({map:glow,
      transparent:true,opacity:.85,depthWrite:false}))
    sprite.scale.setScalar(2.6); sprite.position.y = .45
    group.add(sprite)
  }
  const pillar = new T.Mesh(new T.CylinderGeometry(.16,.3,30,10,1,true),
    new T.MeshBasicMaterial({color:0xffc24d,transparent:true,opacity:.1,
      depthWrite:false,depthTest:false,blending:T.AdditiveBlending}))
  pillar.position.y = 15; pillar.renderOrder = 8
  group.add(pillar)
  return group
}

function photoMesh(glow) {
  const group = new T.Group()
  const ring = new T.Mesh(new T.TorusGeometry(2.6,.09,8,44),
    new T.MeshBasicMaterial({color:0x7fd4ff,transparent:true,opacity:.9,
      depthWrite:false}))
  ring.rotation.x = Math.PI/2; ring.position.y = .12
  group.add(ring)
  if (glow) {
    const sprite = new T.Sprite(new T.SpriteMaterial({map:glow,
      color:0x9fdcff,transparent:true,opacity:.8,depthWrite:false}))
    sprite.scale.setScalar(3.4); sprite.position.y = 1.6
    group.add(sprite)
  }
  const pillar = new T.Mesh(new T.CylinderGeometry(.2,.36,34,10,1,true),
    new T.MeshBasicMaterial({color:0x7fd4ff,transparent:true,opacity:.09,
      depthWrite:false,depthTest:false,blending:T.AdditiveBlending}))
  pillar.position.y = 17; pillar.renderOrder = 8
  group.add(pillar)
  group.userData.ring = ring
  return group
}

export function createProgress(ctx,{motor,onLevelUp=()=>{}}={}) {
  const city = ctx?.island ? 'manhattan' : 'sunset'
  const progression = createProgression({city})
  const group = new T.Group(); group.name = 'progression'
  ctx.scene.add(group)
  const glow = glowTexture()
  const nearby = []

  // Snap a seeded spot onto the nearest roof that can hold it.
  function snap(item) {
    let best = null, bestScore = Infinity
    if (motor?.geo?.query) {
      const reach = item.kind === 'photo' ? 150 : 110
      const shapes = motor.geo.query(item.x-reach,item.z-reach,
        item.x+reach,item.z+reach,nearby)
      for (const s of shapes) {
        if (s.dynamic || !s.roof || !s.player) continue
        const top = s.maxY
        if (!Number.isFinite(top) || top < STREET_Y+7 || top > STREET_Y+240)
          continue
        if ((s.maxX-s.minX) < 5 || (s.maxZ-s.minZ) < 5) continue
        const cx = clamp(item.x,s.minX+1.4,s.maxX-1.4)
        const cz = clamp(item.z,s.minZ+1.4,s.maxZ-1.4)
        const d = Math.hypot(cx-item.x,cz-item.z)
        // Photos want a view, not the tallest tower in the district.
        const heightPenalty = item.kind === 'photo'
          ? Math.max(0,top-(STREET_Y+55))*.8 : 0
        const score = d+heightPenalty
        if (score < bestScore) { bestScore = score; best = {x:cx,y:top,z:cz} }
      }
    }
    return best ?? {x:item.x,y:STREET_Y+.15,z:item.z}
  }

  const items = collectiblesFor(city).map(def => {
    const at = snap(def)
    const done = def.kind === 'photo'
      ? progression.isPhotoDone(def.id) : progression.isCollected(def.id)
    const mesh = def.kind === 'photo' ? photoMesh(glow) : backpackMesh(glow)
    mesh.position.set(at.x,at.y,at.z)
    mesh.rotation.y = (at.x*7+at.z*13)%Math.PI
    if (done && def.kind === 'backpack') mesh.visible = false
    if (done && def.kind === 'photo') {
      mesh.userData.ring.material.color.set(0x2fbf71)
      mesh.userData.ring.material.opacity = .35
      mesh.children.forEach(c => { if (c.isSprite) c.visible = false })
    }
    group.add(mesh)
    const item = {...def,...at,mesh,done}
    if (!done) setDynamicMapPlace('collectible:'+def.id,
      {name:def.name,kind:def.kind,x:at.x,y:at.y,z:at.z})
    return item
  })
  releaseStatic(group)

  // ---- HUD: level plate (above health), toasts, district banner ----
  let hud = null, hudTitle = null, hudBar = null, hudNext = null
  let toastBox = null, banner = null, prompt = null, flash = null
  if (typeof document !== 'undefined') {
    hud = document.createElement('div')
    hud.id = 'progression-hud'
    hud.setAttribute('aria-hidden','true')
    hud.style.cssText = 'display:none;position:fixed;left:18px;bottom:58px;z-index:6;'+
      'width:min(240px,42vw);font:700 11px/1.25 system-ui,sans-serif;'+
      'letter-spacing:.12em;color:#fff;text-shadow:0 1px 4px #0009;pointer-events:none'
    hud.innerHTML = '<div class="prog-title"></div>'+
      '<div style="height:7px;margin-top:3px;background:#000a;'+
      'border:1px solid #fff8;border-radius:99px;overflow:hidden">'+
      '<i style="display:block;height:100%;width:0%;'+
      'background:linear-gradient(90deg,#ffc24d,#ff7a59);border-radius:99px;'+
      'transition:width .35s"></i></div>'+
      '<div class="prog-next" style="opacity:.85;font-weight:600;'+
      'letter-spacing:.04em;margin-top:2px"></div>'
    hudTitle = hud.querySelector('.prog-title')
    hudBar = hud.querySelector('i')
    hudNext = hud.querySelector('.prog-next')
    toastBox = document.createElement('div')
    toastBox.id = 'progression-toasts'
    toastBox.style.cssText = 'position:fixed;left:50%;top:158px;transform:translateX(-50%);'+
      'z-index:7;display:flex;flex-direction:column;align-items:center;gap:6px;'+
      'pointer-events:none;font:800 15px/1.25 system-ui,sans-serif;'+
      'letter-spacing:.06em;color:#fff;text-shadow:0 2px 10px #000c;text-align:center'
    banner = document.createElement('div')
    banner.id = 'progression-banner'
    banner.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);'+
      'z-index:6;pointer-events:none;opacity:0;transition:opacity .4s;'+
      'font:800 clamp(18px,3.4vw,30px)/1.2 system-ui,sans-serif;letter-spacing:.18em;'+
      'color:#fff;text-shadow:0 2px 14px #000c;text-align:center'
    prompt = document.createElement('div')
    prompt.id = 'progression-prompt'
    prompt.style.cssText = 'position:fixed;left:50%;bottom:118px;transform:translateX(-50%);'+
      'z-index:6;pointer-events:none;display:none;padding:7px 14px;border-radius:99px;'+
      'background:rgba(10,10,18,.62);font:700 13px/1.2 system-ui,sans-serif;'+
      'letter-spacing:.06em;color:#dff3ff;text-shadow:0 1px 4px #0009'
    flash = document.createElement('div')
    flash.style.cssText = 'position:fixed;inset:0;z-index:8;pointer-events:none;'+
      'opacity:0;background:#fff'
    document.body.append(hud,toastBox,banner,prompt,flash)
  }

  let revealed = false, elapsed = 0
  const toasts = []
  let bannerTimer = 0, flashLevel = 0
  let currentDistrict = null, districtTimer = 0, photoHold = 0, photoItem = null

  function paintHud() {
    if (!hud) return
    const p = progression.progress
    hudTitle.textContent = `LVL ${p.level} · ${progression.title.toUpperCase()}`+
      (p.need ? ` · ${p.into}/${p.need} XP` : ' · MAX')
    hudBar.style.width = Math.round(p.fraction*100)+'%'
    const next = progression.nextUnlock
    hudNext.textContent = next
      ? `Next: ${next.label} (LVL ${next.level})` : 'Everything unlocked'
  }
  paintHud()

  function toast(text,big=false) {
    if (!toastBox) { toasts.push({text,life:3}); return }
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText = 'padding:7px 16px;border-radius:99px;'+
      `background:rgba(10,10,18,${big?.78:.6});`+
      (big ? 'font-size:19px;color:#ffd98a;' : '')
    toastBox.append(el)
    toasts.push({el,life:big ? 4.5 : 3.2})
    while (toasts.length > 4) {
      const old = toasts.shift(); old.el?.remove()
    }
  }
  function showBanner(district) {
    if (!banner) return
    const row = progression.tracker().find(r => r.id === district.id)
    banner.innerHTML = ''
    const name = document.createElement('div')
    name.textContent = district.name.toUpperCase()
    const sub = document.createElement('div')
    sub.style.cssText = 'font-size:13px;letter-spacing:.1em;opacity:.92'
    sub.textContent = row
      ? `Crimes stopped ${row.crimes} · Backpacks ${row.backpacks}/${row.backpacksTotal}`+
        ` · Photo ${row.photo ? '✓' : '○'}` : ''
    banner.append(name,sub)
    banner.style.opacity = 1
    bannerTimer = 3.6
  }
  let audio = null
  function chime(big=false) {
    try {
      if (typeof localStorage !== 'undefined' &&
          localStorage.getItem('swing-sound') === 'off') return
      audio ??= new (window.AudioContext||window.webkitAudioContext)()
      if (audio.state === 'suspended') audio.resume()
      const notes = big ? [660,880,1320] : [880,1174]
      notes.forEach((freq,i) => {
        const osc = audio.createOscillator(), gain = audio.createGain()
        osc.type = 'sine'; osc.frequency.value = freq
        gain.gain.setValueAtTime(.12,audio.currentTime+i*.09)
        gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+i*.09+.35)
        osc.connect(gain).connect(audio.destination)
        osc.start(audio.currentTime+i*.09)
        osc.stop(audio.currentTime+i*.09+.4)
      })
    } catch { /* sound is a garnish */ }
  }
  // Toast whatever an award changed: XP line, level-ups, unlocks,
  // district-complete bonus. Returns the award for the caller.
  function announce(result,headline) {
    if (!result) return result
    toast(`${headline} +${result.xp} XP`)
    for (const level of result.levelUps) {
      toast(`LEVEL ${level} — ${progression.title}`,true)
      onLevelUp(level)
    }
    for (const unlock of result.unlocks)
      toast(`Unlocked: ${unlock.label}`+
        (unlock.kind === 'outfit' ? ' (Customizer)' : ''))
    if (result.bonus) {
      toast(`DISTRICT COMPLETE +${DISTRICT_COMPLETE_XP} XP`,true)
      for (const level of result.bonus.levelUps) {
        toast(`LEVEL ${level} — ${progression.title}`,true)
        onLevelUp(level)
      }
      for (const unlock of result.bonus.unlocks)
        toast(`Unlocked: ${unlock.label}`+
          (unlock.kind === 'outfit' ? ' (Customizer)' : ''))
    }
    chime(result.levelUps.length > 0 || !!result.bonus)
    paintHud()
    // Keep a showing district banner honest after an award.
    if (bannerTimer > 0 && currentDistrict)
      showBanner(districtAt(city,motor?.position?.x ?? 0,
        motor?.position?.z ?? 0))
    return result
  }

  function finishItem(item) {
    item.done = true
    setDynamicMapPlace('collectible:'+item.id,null)
    if (item.kind === 'backpack') item.mesh.visible = false
    else {
      item.mesh.userData.ring.material.color.set(0x2fbf71)
      item.mesh.userData.ring.material.opacity = .35
      item.mesh.children.forEach(c => { if (c.isSprite) c.visible = false })
    }
  }

  function step(dt,p,active=true) {
    elapsed += dt
    // Toast/banner/flash lifetimes run even when paused-ish.
    for (let i = toasts.length-1; i >= 0; i--) {
      toasts[i].life -= dt
      if (toasts[i].el && toasts[i].life < .5)
        toasts[i].el.style.opacity = Math.max(0,toasts[i].life/.5)
      if (toasts[i].life <= 0) { toasts[i].el?.remove(); toasts.splice(i,1) }
    }
    if (bannerTimer > 0) {
      bannerTimer -= dt
      if (bannerTimer <= 0 && banner) banner.style.opacity = 0
    }
    if (flashLevel > 0) {
      flashLevel = Math.max(0,flashLevel-dt*2.2)
      if (flash) flash.style.opacity = flashLevel
    }
    if (hud) hud.style.display = revealed && active ? '' : 'none'
    if (!active || !p) { if (prompt) prompt.style.display = 'none'; return }

    // District banner on crossing into a new district.
    districtTimer -= dt
    if (districtTimer <= 0) {
      districtTimer = .5
      const district = districtAt(city,p.x,p.z)
      if (district && district.id !== currentDistrict) {
        const first = currentDistrict === null
        currentDistrict = district.id
        if (revealed) showBanner(district)
      }
    }

    // Collectibles: bob/spin the near ones, hide the far ones,
    // collect on touch. Photo spots need a short stand in the ring.
    let promptText = ''
    let inPhoto = null
    for (const item of items) {
      if (item.done && item.kind === 'backpack') continue
      const dx = item.x-p.x, dz = item.z-p.z
      const dist = Math.hypot(dx,dz)
      item.mesh.visible = dist < 340 && !(item.done && item.kind === 'backpack')
      if (dist > 340) continue
      if (item.kind === 'backpack' && !item.done) {
        item.mesh.rotation.y += dt*1.4
        item.mesh.position.y = item.y+.25+Math.sin(elapsed*2.4+item.x)*.12
        if (dist < 2.6 && Math.abs(item.y+ .4-p.y) < 3.2) {
          const result = progression.collect(item)
          finishItem(item)
          const row = progression.tracker()
            .find(r => r.id === item.district)
          announce(result,`🎒 Backpack found`+
            (row ? ` (${row.backpacks}/${row.backpacksTotal} in ${row.name})` : ''))
        } else if (dist < 30)
          promptText = `🎒 Backpack nearby — ${Math.round(dist)}m`
      } else if (item.kind === 'photo' && !item.done) {
        const ring = item.mesh.userData.ring
        const s = 1+Math.sin(elapsed*3)*.05
        ring.scale.set(s,s,1)
        if (dist < 3 && Math.abs(item.y-p.y) < 3.5) inPhoto = item
        else if (dist < 45)
          promptText = `📷 Photo spot — ${Math.round(dist)}m · stand in the blue ring`
      }
    }
    if (inPhoto) {
      if (photoItem !== inPhoto) { photoItem = inPhoto; photoHold = 0 }
      // Hold still means it: running/swinging through the ring does
      // not take the photo (the prompt always said so).
      const speed = motor?.velocity
        ? Math.hypot(motor.velocity.x,motor.velocity.z) : 0
      if (speed < 1.4) photoHold += dt
      else photoHold = Math.max(0,photoHold-dt*2)
      promptText = speed < 1.4
        ? `📷 Hold still… ${Math.min(100,Math.round(photoHold*100))}%`
        : '📷 Stand in the ring to take the photo'
      if (photoHold >= 1) {
        const result = progression.photo(inPhoto)
        finishItem(inPhoto)
        flashLevel = .85
        if (flash) flash.style.opacity = flashLevel
        announce(result,`📷 Photo taken · ${inPhoto.name.replace('Photo spot · ','')}`)
        photoItem = null; photoHold = 0; promptText = ''
      }
    } else { photoItem = null; photoHold = 0 }
    if (prompt) {
      prompt.style.display = promptText && revealed ? '' : 'none'
      if (promptText && prompt.textContent !== promptText)
        prompt.textContent = promptText
    }
  }

  return {
    progression,items,city,
    tracker:() => progression.tracker(),
    gadgetStats:base => progression.gadgetStats(base),
    // Combat calls this when a crime stops; XP is tied to the crime
    // type, the style rank earned in it, and its district.
    crimeStopped(info) {
      const result = progression.crimeStopped(info)
      announce(result,`Crime stopped in ${result.district.name}`+
        (result.debut ? ' (first here!)' : ''))
      return result
    },
    toast,step,paintHud,
    set revealed(v) {
      revealed = !!v
      if (hud) hud.style.display = revealed ? '' : 'none'
      if (revealed) paintHud()
    },
    get revealed() { return revealed },
    get district() { return currentDistrict },
  }
}

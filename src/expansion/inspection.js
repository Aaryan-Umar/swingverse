import * as T from 'three'

// Reversible first-person pick-up / examine trial for explorable
// interiors. The shipped object is a small procedural frost crystal
// (the Fab Frostscape / Inspection downloads had not arrived when this
// was built); registerInspectionModel() is the export hook a downloaded
// GLB scene can be swapped in through without touching interiors code.
// Nothing persists: put it back and the room is exactly as it was.
let registeredModel = null
export function registerInspectionModel(scene) {
  registeredModel = scene ?? null
  return !!registeredModel
}
export function inspectionModelReady() { return !!registeredModel }

export function createInspectionState() {
  return {held:false, examined:0}
}
// Pure transition: grip near the object picks it up; grip again while
// held puts it back. Returns 'pickup' | 'putback' | null.
export function inspectionTransition(state,{near=false,firstPerson=false,gripDown=false}={}) {
  if (!gripDown) return null
  if (state.held) { state.held = false; return 'putback' }
  if (near && firstPerson) {
    state.held = true; state.examined++
    return 'pickup'
  }
  return null
}
export function inspectionPrompt(state,{near=false,firstPerson=false,device='keyboard'}={}) {
  const grip=device==='gamepad'?'RT':device==='touch'?'Swing button':'E'
  const view=device==='gamepad'?'tap View':device==='touch'?'Pause → View':'V'
  if (state.held)
    return `Examining frost crystal — press ${grip} again to put it back`
  if (near && firstPerson)
    return `Frost crystal — press ${grip} to pick up and examine`
  if (near)
    return `Frost crystal — switch to first person (${view}) to examine it`
  return null
}

function fallbackCrystal() {
  const group = new T.Group()
  const ice = new T.MeshStandardMaterial({color:0xbfe8ff,roughness:.12,
    metalness:.05,transparent:true,opacity:.88,emissive:0x1d4e6e,
    emissiveIntensity:.55})
  const core = new T.Mesh(new T.OctahedronGeometry(.16,0),ice)
  core.scale.set(.72,1.55,.72)
  group.add(core)
  for (let i=0;i<5;i++) {
    const shard = new T.Mesh(new T.ConeGeometry(.045,.24,5),ice)
    const a = i/5*Math.PI*2
    shard.position.set(Math.cos(a)*.11,-.08,Math.sin(a)*.11)
    shard.rotation.set(Math.sin(a)*.55,0,-Math.cos(a)*.55)
    group.add(shard)
  }
  const ring = new T.Mesh(new T.TorusGeometry(.2,.012,8,32),
    new T.MeshStandardMaterial({color:0xffd27a,roughness:.3,metalness:.7,
      emissive:0x6e4a12,emissiveIntensity:.4}))
  ring.rotation.x = Math.PI/2.4
  group.add(ring)
  return group
}

export function createInspectionObjects(ctx, spots, settings=null) {
  const state = createInspectionState()
  const items = spots.map(spot => {
    const object = registeredModel ? registeredModel.clone(true) : fallbackCrystal()
    object.position.set(spot.x,spot.y,spot.z)
    object.userData.home = {x:spot.x,y:spot.y,z:spot.z}
    object.userData.building = spot.name
    ctx.scene.add(object)
    return object
  })
  let heldItem = null, prompt = null, hud = null
  if (typeof document !== 'undefined') {
    hud = document.createElement('div')
    hud.id = 'expansion-inspection'
    hud.setAttribute('aria-hidden','true')
    hud.style.cssText = 'position:fixed;left:50%;bottom:172px;transform:translateX(-50%);'+
      'z-index:7;max-width:min(560px,92vw);padding:9px 16px;border-radius:99px;'+
      'background:rgba(10,24,38,.86);border:1px solid rgba(150,220,255,.8);'+
      'color:#e6f6ff;font:700 14px/1.35 system-ui,sans-serif;text-align:center;'+
      'pointer-events:none;display:none'
    document.body.append(hud)
  }
  const forward = new T.Vector3()
  function step(dt,player,input={}) {
    const firstPerson = settings ? !!settings.firstPerson : !!ctx.firstPerson?.first
    let nearest = null, nearestDist = Infinity
    for (const item of items) {
      const home = item.userData.home
      const d = Math.hypot(player.x-home.x,player.y-home.y,player.z-home.z)
      item.visible = d < 90 || item === heldItem
      if (d < nearestDist) { nearestDist = d; nearest = item }
    }
    const near = nearestDist < 2.4
    const action = inspectionTransition(state,
      {near,firstPerson,gripDown:!!input.gripDown})
    if (action === 'pickup') heldItem = nearest
    if (action === 'putback' && heldItem) {
      const home = heldItem.userData.home
      heldItem.position.set(home.x,home.y,home.z)
      heldItem.rotation.set(0,0,0)
      heldItem = null
    }
    const t = performance.now()*.001
    for (const item of items) {
      if (item === heldItem) continue
      item.rotation.y += dt*.7
      item.position.y = item.userData.home.y + Math.sin(t*1.7+item.userData.home.x)*.025
    }
    if (heldItem && ctx.camera) {
      ctx.camera.getWorldDirection(forward)
      heldItem.position.copy(ctx.camera.position)
        .addScaledVector(forward,.62)
      heldItem.position.y -= .14
      heldItem.rotation.y += dt*1.15
      heldItem.rotation.x = Math.sin(t*.8)*.18
    }
    const next = inspectionPrompt(state,{near,firstPerson,device:input.device})
    if (next !== prompt) {
      prompt = next
      if (hud) {
        hud.textContent = next ?? ''
        hud.style.display = next ? '' : 'none'
      }
    }
    return {held:state.held,near,prompt,examined:state.examined}
  }
  return {step,state,items,get prompt(){return prompt},
    get held(){return state.held}}
}

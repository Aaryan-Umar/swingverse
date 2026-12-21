import * as T from 'three'

// A news helicopter that circles the city for a while, leaves, and comes
// back. Its belly/skids are a moving swing anchor, its body and skids are
// dynamic colliders (land/ride), and its rotor disc is lethal.
//
// Size/height: the model is scaled 1.5x across/along and 1.22x tall
// (HELI_SCALE_XZ / HELI_SCALE_Y) and cruises roughly 80-100 m higher
// than the first version, so it reads as a proper news helicopter over
// the rooftops. Every derived quantity follows the same scale: rotor
// kill disc radius/height, body ellipsoid, colliders, skid anchor. The
// swing anchor reach is extended to match the higher cruise, so a throw
// from a tall rooftop can still catch the skids.
export const HELI_SCALE_XZ = 1.5
export const HELI_SCALE_Y = 1.22
export const ROTOR_RADIUS = 7.6*HELI_SCALE_XZ
export const ROTOR_Y = 2.35*HELI_SCALE_Y
export const SKID_Y = -2.35*HELI_SCALE_Y
export const ANCHOR_RANGE = 205
const CYCLE = 100, PRESENT = 62
// Cruise altitude for a city whose summit roof is summitY: well above
// ordinary rooftops, still within ANCHOR_RANGE of a tall one.
export const cruiseAltitude = summitY => Math.min(315,Math.max(245,summitY*.62))

export function helicopterAt(t, centre = [0,0], altitude = 272) {
  const phase = ((t+20)%CYCLE+CYCLE)%CYCLE
  const present = phase < PRESENT
  const angle = t*.045
  const radius = 250+42*Math.sin(t*.021)
  const pos = new T.Vector3(
    centre[0]+Math.cos(angle)*radius,
    altitude+17*Math.sin(t*.13)+7*Math.sin(t*.047),
    centre[1]+Math.sin(angle)*radius)
  const next = new T.Vector3(
    centre[0]+Math.cos(angle+.045)* (250+42*Math.sin((t+1)*.021)),
    altitude+17*Math.sin((t+1)*.13)+7*Math.sin((t+1)*.047),
    centre[1]+Math.sin(angle+.045)*(250+42*Math.sin((t+1)*.021)))
  const velocity = next.sub(pos)
  return {present, phase, position:pos, velocity,
    yaw:Math.atan2(velocity.x,velocity.z)}
}

export function rotorHit(player, heli) {
  if (!heli?.present) return false
  const dx = player.x-heli.position.x, dz = player.z-heli.position.z
  const dy = (player.y+.95)-(heli.position.y+ROTOR_Y)
  return dx*dx+dz*dz < ROTOR_RADIUS*ROTOR_RADIUS && Math.abs(dy) < .8
}

export function bodyHit(player, heli) {
  if (!heli?.present) return 0
  const dx = player.x-heli.position.x, dy = player.y+.9-heli.position.y,
    dz = player.z-heli.position.z
  const d = (dx/(3.4*HELI_SCALE_XZ))**2+(dy/(2.1*HELI_SCALE_Y))**2+
    (dz/(6.4*HELI_SCALE_XZ))**2
  return d < 1 ? 1-d : 0
}

function box(w,h,d,color,x=0,y=0,z=0,rough=.55) {
  const mesh = new T.Mesh(new T.BoxGeometry(w,h,d),
    new T.MeshStandardMaterial({color,roughness:rough,metalness:.18}))
  mesh.position.set(x,y,z)
  return mesh
}
function capsule(r,len,color,x,y,z,rx=0,rz=0) {
  const mesh = new T.Mesh(new T.CapsuleGeometry(r,len,6,14),
    new T.MeshStandardMaterial({color,roughness:.42,metalness:.22}))
  mesh.position.set(x,y,z)
  mesh.rotation.set(rx,0,rz)
  return mesh
}

export function createHelicopter(ctx) {
  const summit = ctx.summit?.position ?? [0,420,0]
  const centre = [summit[0],summit[2]]
  const altitude = cruiseAltitude(summit[1])
  const group = new T.Group()
  group.name = 'News helicopter'
  const white = 0xf2f3f5, red = 0xc8102e, dark = 0x171a20, glass = 0x10202e
  const body = capsule(1.65,4.6,white,0,0,0,Math.PI/2)
  body.scale.set(1.08,.92,1)
  group.add(body)
  group.add(box(3.45,.72,5.8,red,0,-.72,.25))
  const cabin = capsule(1.28,1.7,glass,0,.38,2.55,Math.PI/2)
  cabin.material = new T.MeshStandardMaterial({color:glass,roughness:.12,metalness:.35,
    transparent:true,opacity:.92})
  group.add(cabin)
  group.add(box(1.15,.8,1.5,dark,0,1.55,-.4))
  const tail = capsule(.42,6.8,white,0,.42,-6.4,Math.PI/2)
  group.add(tail)
  group.add(box(.18,2.3,1.15,red,0,1.05,-10.1))
  group.add(box(2.5,.16,.8,dark,0,.25,-9.7))
  // Skids and struts: the swing anchor hangs between them.
  for (const side of [-1,1]) {
    const skid = capsule(.11,5.6,dark,side*1.75,-2.35,.45,Math.PI/2)
    group.add(skid)
    for (const z of [-1.5,1.9]) {
      const strut = box(.13,1.55,.13,dark,side*1.45,-1.55,z)
      strut.rotation.z = side*.38
      group.add(strut)
    }
  }
  const mast = box(.28,1.05,.28,dark,0,2.0,-.35)
  group.add(mast)
  const rotor = new T.Group()
  rotor.position.set(0,2.35,-.35)
  for (let i=0;i<2;i++) {
    const blade = box(ROTOR_RADIUS/HELI_SCALE_XZ*2,.07,.42,dark)
    blade.rotation.y = i*Math.PI/2
    rotor.add(blade)
    const tip = box(.8,.09,.46,red,ROTOR_RADIUS/HELI_SCALE_XZ-.4,0,0)
    tip.rotation.y = i*Math.PI/2
    tip.position.set(Math.cos(i*Math.PI/2)*(ROTOR_RADIUS/HELI_SCALE_XZ-.4),0,-Math.sin(i*Math.PI/2)*(ROTOR_RADIUS/HELI_SCALE_XZ-.4))
    rotor.add(tip)
  }
  const disc = new T.Mesh(new T.CircleGeometry(ROTOR_RADIUS/HELI_SCALE_XZ,40),
    new T.MeshBasicMaterial({color:0x111318,transparent:true,opacity:.16,
      side:T.DoubleSide,depthWrite:false}))
  disc.rotation.x = -Math.PI/2
  rotor.add(disc)
  group.add(rotor)
  const tailRotor = new T.Group()
  tailRotor.position.set(.22,1.05,-10.1)
  for (let i=0;i<2;i++) {
    const blade = box(.07,2.1,.24,dark)
    blade.rotation.x = i*Math.PI/2
    tailRotor.add(blade)
  }
  group.add(tailRotor)
  const beacon = new T.Mesh(new T.SphereGeometry(.17,10,8),
    new T.MeshBasicMaterial({color:0xff2233}))
  beacon.position.set(0,2.0,-2.2)
  group.add(beacon)
  const beam = new T.Mesh(new T.ConeGeometry(7,42,24,1,true),
    new T.MeshBasicMaterial({color:0xfff2c4,transparent:true,opacity:.10,
      blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
  beam.position.set(0,-22,1.5)
  beam.rotation.x = .12
  group.add(beam)
  group.scale.set(HELI_SCALE_XZ,HELI_SCALE_Y,HELI_SCALE_XZ)
  group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false } })
  ctx.scene.add(group)

  const anchor = new T.Vector3()
  anchor.moving = true
  let state = helicopterAt(0,centre,altitude)
  let audio = null

  function ensureAudio() {
    if (audio || typeof AudioContext === 'undefined') return
    try {
      if (localStorage.getItem('swing-sound') === 'off') return
    } catch {}
    const ac = new AudioContext()
    const buffer = ac.createBuffer(1,ac.sampleRate,ac.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i=0;i<data.length;i++) data[i] = Math.random()*2-1
    const noise = ac.createBufferSource()
    noise.buffer = buffer; noise.loop = true
    const filter = ac.createBiquadFilter()
    filter.type = 'lowpass'; filter.frequency.value = 420
    const gain = ac.createGain(); gain.gain.value = 0
    const lfo = ac.createOscillator(); lfo.frequency.value = 11
    const lfoGain = ac.createGain(); lfoGain.gain.value = .012
    lfo.connect(lfoGain).connect(gain.gain)
    noise.connect(filter).connect(gain).connect(ac.destination)
    noise.start(); lfo.start()
    audio = {ac,gain}
  }
  if (typeof addEventListener !== 'undefined') {
    addEventListener('pointerdown',ensureAudio,{once:true})
    addEventListener('keydown',ensureAudio,{once:true})
  }

  function update(t, player) {
    state = helicopterAt(t,centre,altitude)
    group.visible = state.present
    group.position.copy(state.position)
    group.rotation.set(.035,state.yaw,.16)
    rotor.rotation.y = t*23
    tailRotor.rotation.x = t*31
    beacon.material.color.setHex(Math.sin(t*7) > .55 ? 0xff3344 : 0x550008)
    beam.material.opacity = .04+.11*(ctx.u?.night?.value ?? 0)
    anchor.copy(state.position); anchor.y += SKID_Y-.1
    if (audio) {
      const dist = player ? player.distanceTo(state.position) : 999
      const target = state.present ? Math.max(0,.055*(1-dist/430)) : 0
      audio.gain.gain.setTargetAtTime(target,audio.ac.currentTime,.18)
    }
    return state
  }

  function shapes(t) {
    const s = helicopterAt(t,centre,altitude)
    if (!s.present) return []
    const v = s.velocity
    return [
      {id:900001,x:s.position.x,y:s.position.y,z:s.position.z,
        w:4.4*HELI_SCALE_XZ,h:3.3*HELI_SCALE_Y,d:11*HELI_SCALE_XZ,
        yaw:s.yaw,vx:v.x,vy:v.y,vz:v.z,tag:'helicopter',grip:false,roof:true},
      {id:900002,x:s.position.x,y:s.position.y+SKID_Y,z:s.position.z,
        w:4.2*HELI_SCALE_XZ,h:.32*HELI_SCALE_Y,d:7.4*HELI_SCALE_XZ,
        yaw:s.yaw,vx:v.x,vy:v.y,vz:v.z,tag:'helicopter-skid',grip:false,roof:true}
    ]
  }

  function swingAnchor(origin, aim) {
    if (!state.present) return null
    const to = anchor.clone().sub(origin)
    const dist = to.length()
    if (dist < 10 || dist > ANCHOR_RANGE || to.y < 3.5) return null
    const dot = to.normalize().dot(aim)
    return dot > .22 ? {point:anchor,dist,dot} : null
  }

  ctx.tick?.((t,dt,camera,p) => update(t,p))
  update(0)
  return {group,anchor,update,shapes,swingAnchor,
    get state(){ return state },
    get present(){ return state.present }}
}

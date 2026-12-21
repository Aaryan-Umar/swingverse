import * as T from 'three'
import {densityScale} from './settings.js'

// Interactive street life layered over the cities' ambient crowds/traffic:
// pedestrians who walk, cross, flinch, gather and take photos, and
// vehicles (car/taxi/police/bus) that follow lanes, stop at lights, brake
// and honk for the player, and can be landed on / ridden (dynamic
// colliders, tag 'car' so health applies). Density settings scale counts.
export const lifeCounts = (settings,low=false) => ({
  people:Math.round((low?18:38)*densityScale(settings.people)),
  traffic:Math.round((low?8:15)*densityScale(settings.traffic))
})
export function brakeTarget({gap,speed,red}) {
  if (red) return 0
  if (gap < 9) return 0
  if (gap < 24) return Math.min(speed,Math.max(0,(gap-9)*.55))
  return speed
}
export const shouldHonk = (gap,closing,cooldown) => gap < 20 && closing > 2 && cooldown <= 0

const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]
const coatColours = [0x334155,0x7f1d1d,0x14532d,0x713f12,0x1e3a5f,0x581c87,0x0f766e,0x9a3412,0xe5e7eb,0x111827]
const carColours = [0xd6d9de,0x1f2937,0x7f1d1d,0x1d4ed8,0x065f46,0x9ca3af,0x78350f,0x111827]

function box(w,h,d,color,x=0,y=0,z=0) {
  const m = new T.Mesh(new T.BoxGeometry(w,h,d),
    new T.MeshStandardMaterial({color,roughness:.5,metalness:.15}))
  m.position.set(x,y,z); return m
}

function makePerson() {
  const g = new T.Group()
  const coat = pick(coatColours), skin = pick([0x8d5524,0xc68642,0xe0ac69,0xf1c27d,0x5c3a21])
  const torso = box(.46,.72,.27,coat,0,1.08,0); g.add(torso)
  const head = new T.Mesh(new T.SphereGeometry(.17,12,10),
    new T.MeshStandardMaterial({color:skin,roughness:.65}))
  head.position.y = 1.66; g.add(head)
  const hair = new T.Mesh(new T.SphereGeometry(.175,12,8,0,Math.PI*2,0,Math.PI*.55),
    new T.MeshStandardMaterial({color:pick([0x111111,0x3b2314,0x6b4423,0xb8b0a4]),roughness:.9}))
  hair.position.y = 1.69; g.add(hair)
  const legs = [], arms = []
  for (const side of [-1,1]) {
    const leg = box(.16,.78,.19,0x1f2937,side*.13,.42,0)
    leg.geometry.translate(0,-.34,0); leg.position.y = .78; g.add(leg); legs.push(leg)
    const arm = box(.13,.62,.15,coat,side*.32,1.18,0)
    arm.geometry.translate(0,-.26,0); arm.position.y = 1.36; g.add(arm); arms.push(arm)
  }
  const phone = box(.09,.16,.03,0x0a0a0a,.32,1.52,.22)
  phone.visible = false; g.add(phone)
  const flash = new T.Mesh(new T.SphereGeometry(.09,8,6),
    new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0}))
  flash.position.set(.32,1.58,.3); g.add(flash)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,legs,arms,phone,flash}
}

function makeVehicle(kind) {
  const g = new T.Group()
  const bus = kind === 'bus'
  const len = bus?10.5:4.7, wid = bus?2.55:1.95, bodyY = bus?1.55:.78
  const colour = kind==='taxi'?0xf7b500:kind==='police'?0xf3f4f6:kind==='bus'?0x2563eb:pick(carColours)
  g.add(box(wid,bus?2.5:.72,len,colour,0,bodyY,0))
  if (!bus) g.add(box(wid*.88,.62,len*.48,0x101820,0,1.28,-.15))
  else g.add(box(wid+.04,.85,len*.9,0x0f2233,0,2.05,0))
  if (kind === 'taxi') g.add(box(.72,.24,.34,0x111111,0,1.78,-.15))
  let lightBar = null
  if (kind === 'police') {
    g.add(box(wid*.96,.34,len*.2,0x111827,0,.82,-len*.28))
    lightBar = new T.Group()
    const red = box(.5,.18,.34,0xff2233,-.3,1.72,-.15)
    const blue = box(.5,.18,.34,0x2244ff,.3,1.72,-.15)
    red.material = new T.MeshBasicMaterial({color:0xff2233})
    blue.material = new T.MeshBasicMaterial({color:0x2244ff})
    lightBar.add(red,blue); g.add(lightBar)
  }
  const wheelGeo = new T.CylinderGeometry(bus?.52:.36,bus?.52:.36,.28,14)
  const wheelMat = new T.MeshStandardMaterial({color:0x0a0a0c,roughness:.9})
  const wheels = []
  for (const x of [-wid/2,wid/2]) for (const z of [-len*.34,len*.34]) {
    const w = new T.Mesh(wheelGeo,wheelMat)
    w.rotation.z = Math.PI/2; w.position.set(x,bus?.52:.36,z); g.add(w); wheels.push(w)
  }
  const lamps = []
  for (const side of [-1,1]) {
    const lamp = new T.Mesh(new T.SphereGeometry(.13,8,6),
      new T.MeshBasicMaterial({color:0xfff3c4}))
    lamp.position.set(side*wid*.34,bus?1:.78,len/2+.03); g.add(lamp); lamps.push(lamp)
    const tail = new T.Mesh(new T.BoxGeometry(.3,.13,.05),
      new T.MeshBasicMaterial({color:0xaa1122}))
    tail.position.set(side*wid*.34,bus?1:.82,-len/2-.03); g.add(tail)
  }
  const beam = new T.Mesh(new T.ConeGeometry(2.6,15,18,1,true),
    new T.MeshBasicMaterial({color:0xffedb8,transparent:true,opacity:0,
      blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
  beam.rotation.x = -Math.PI/2+.06
  beam.position.set(0,.75,len/2+7.2); g.add(beam)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,wheels,beam,lightBar,kind,len,wid,height:bus?2.9:1.62}
}

export function createStreetLife(ctx,{motor,settings}) {
  const geo = motor.geo, nearby = []
  const people = [], vehicles = []
  let honkCooldown = 0, audio = null, elapsed = 0
  const blocked = (x,z) => {
    const shapes = geo.query(x-1,z-1,x+1,z+1,nearby,-2,4)
    return shapes.some(s => !s.dynamic && s.player && s.maxY > 2.5 && geo.overlap(s,x,z,.5))
  }
  function lane(player,sidewalk=false) {
    for (let tries=0;tries<24;tries++) {
      const axis = Math.random()<.5?'x':'z'
      const base = axis==='x'?player.z:player.x
      const coord = Math.round((base+rand(-150,150))/6)*6+(sidewalk?pick([-4.5,4.5]):pick([-2.2,2.2]))
      const along = (axis==='x'?player.x:player.z)+rand(-190,190)
      let clear = 0
      for (let d=-70;d<=70;d+=14) {
        const x = axis==='x'?along+d:coord, z = axis==='x'?coord:along+d
        if (!blocked(x,z)) clear++
      }
      if (clear >= 8) return {axis,coord,along,dir:Math.random()<.5?-1:1}
    }
    return {axis:'x',coord:player.z+4,along:player.x+60,dir:1}
  }
  function place(agent) {
    const {axis,coord,along} = agent.lane
    agent.group.position.set(axis==='x'?along:coord,0,axis==='x'?coord:along)
    agent.group.rotation.y = axis==='x'
      ? (agent.lane.dir>0?Math.PI/2:-Math.PI/2)
      : (agent.lane.dir>0?0:Math.PI)
  }
  function spawnPerson(player) {
    const made = makePerson()
    const agent = {...made,lane:lane(player,true),speed:rand(1.1,1.9),
      phase:rand(0,9),react:0,photo:0,gather:0,scale:rand(.92,1.05)}
    agent.group.scale.setScalar(agent.scale)
    ctx.scene.add(agent.group); people.push(agent); place(agent)
  }
  function spawnVehicle(player) {
    const kind = pick(['car','car','car','taxi','taxi','police','bus'])
    const made = makeVehicle(kind)
    const agent = {...made,lane:lane(player),speed:0,cruise:rand(8.5,14),
      id:910000+vehicles.length*7+Math.floor(rand(0,5))}
    ctx.scene.add(agent.group); vehicles.push(agent); place(agent)
  }
  function honk() {
    if (typeof AudioContext === 'undefined') return
    try {
      if (localStorage.getItem('swing-sound') === 'off') return
      audio ??= new AudioContext()
      if (audio.state === 'suspended') return
      const t = audio.currentTime
      for (const f of [370,466]) {
        const o = audio.createOscillator(), g = audio.createGain()
        o.type = 'square'; o.frequency.value = f
        g.gain.setValueAtTime(.035,t); g.gain.exponentialRampToValueAtTime(.0001,t+.28)
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t+.3)
      }
    } catch {}
  }
  function step(dt,player,action,lamp=0) {
    elapsed += dt; honkCooldown -= dt
    const counts = lifeCounts(settings,ctx.low)
    while (people.length < counts.people) spawnPerson(player)
    while (vehicles.length < counts.traffic) spawnVehicle(player)
    people.forEach((a,i) => a.group.visible = i < counts.people)
    vehicles.forEach((a,i) => a.group.visible = i < counts.traffic)
    const landed = action.mode === 'land' && action.age < .25 && action.impact > 7
    for (const a of people) {
      if (!a.group.visible) continue
      const p = a.group.position, dist = Math.hypot(p.x-player.x,p.z-player.z)
      if (dist > 300 || Math.abs(player.y) > 90 && dist > 220) {
        a.lane = lane(player,true); place(a); continue
      }
      if (landed && dist < 22 && player.y < 8) { a.react = 1.6; a.gather = rand(2,5) }
      if (action.mode === 'swing' && dist < 34 && player.y > 6 && Math.random() < dt*.12)
        a.photo = 1.4
      a.react = Math.max(0,a.react-dt); a.photo = Math.max(0,a.photo-dt)
      a.gather = Math.max(0,a.gather-dt)
      let speed = a.speed
      if (a.react > 0) speed = 0
      else if (a.gather > 0 && dist > 7) {
        // Gather toward where the player landed, then watch.
        const dx = player.x-p.x, dz = player.z-p.z, d = Math.max(1,dist)
        p.x += dx/d*2.2*dt; p.z += dz/d*2.2*dt
        a.group.rotation.y = Math.atan2(dx,dz); speed = 2.2
      } else {
        a.lane.along += a.lane.dir*speed*dt
        if (Math.random() < dt*.015) a.lane.dir *= -1 // cross / turn back
        place(a)
      }
      if (a.react > 0 || a.photo > 0)
        a.group.rotation.y = Math.atan2(player.x-p.x,player.z-p.z)
      a.phase += dt*(2+speed*2.4)
      const swing = Math.sin(a.phase)*Math.min(1,speed)*.55
      a.legs[0].rotation.x = swing; a.legs[1].rotation.x = -swing
      a.arms[0].rotation.x = a.photo>0?-2.4:-swing*.8
      a.arms[1].rotation.x = a.photo>0?-2.4:swing*.8
      a.group.position.y = a.react>0?Math.abs(Math.sin(a.react*9))*.14:0
      a.phone.visible = a.photo > 0
      a.flash.material.opacity = a.photo>1.25?.95:0
    }
    for (const a of vehicles) {
      if (!a.group.visible) continue
      const p = a.group.position, dist = Math.hypot(p.x-player.x,p.z-player.z)
      if (dist > 340) { a.lane = lane(player); place(a); a.speed = 0; continue }
      // Player ahead in this lane?
      const alongPlayer = a.lane.axis==='x'?player.x:player.z
      const acrossPlayer = a.lane.axis==='x'?player.z:player.x
      const ahead = (alongPlayer-a.lane.along)*a.lane.dir
      const inLane = Math.abs(acrossPlayer-a.lane.coord) < 3.4 && player.y < 3.2
      const gap = inLane && ahead > 0 ? ahead-a.len/2 : Infinity
      // Simple traffic-light cycle at grid intersections.
      const grid = ((a.lane.along%84)+84)%84
      const phase = (elapsed+(a.lane.axis==='x'?0:11))%22
      const red = grid > 78 && phase > 13 && ahead > -4
      const target = brakeTarget({gap,speed:a.cruise,red})
      a.speed += Math.sign(target-a.speed)*Math.min(Math.abs(target-a.speed),dt*(target<a.speed?13:5))
      if (shouldHonk(gap,a.speed,honkCooldown)) { honk(); honkCooldown = 2.5 }
      a.lane.along += a.lane.dir*a.speed*dt
      place(a)
      for (const w of a.wheels) w.rotation.x += a.speed*dt/.36
      a.beam.material.opacity = .16*lamp
      if (a.lightBar) {
        const on = Math.sin(elapsed*11) > 0
        a.lightBar.children[0].material.color.setHex(on?0xff2233:0x550008)
        a.lightBar.children[1].material.color.setHex(on?0x110044:0x3355ff)
      }
    }
  }
  function shapes() {
    return vehicles.filter(a => a.group.visible).map(a => {
      const p = a.group.position, axisX = a.lane.axis==='x'
      return {id:a.id,x:p.x,y:a.height/2,z:p.z,
        w:axisX?a.len:a.wid,h:a.height,d:axisX?a.wid:a.len,yaw:0,
        vx:axisX?a.lane.dir*a.speed:0,vy:0,vz:axisX?0:a.lane.dir*a.speed,
        tag:'car',grip:false,roof:true}
    })
  }
  return {step,shapes,people,vehicles}
}

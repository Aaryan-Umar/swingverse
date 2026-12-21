import * as T from 'three'

// Four explorable rooftop buildings (apartment, office, cafe, penthouse)
// placed on large flat roofs near the summit. Enter through the door, a
// breakable window, or the roof hatch (stairs inside); an elevator cab in
// each corner rides between the penthouse and a street kiosk at the base.
// Walls/floors/furniture are dynamic colliders via ctx.movers.
export const INTERIOR_TYPES = ['Apartment','Office','Cafe','Penthouse']
export function chooseRoofs(shapes,summit,count=4) {
  const candidates = shapes.filter(s => !s.dynamic && s.tag === 'building' && s.roof &&
    s.w >= 24 && s.d >= 20 && s.maxY >= 22 && s.maxY <= 130)
    .sort((a,b) => Math.hypot(a.x-summit[0],a.z-summit[2])-
      Math.hypot(b.x-summit[0],b.z-summit[2]))
  const chosen = []
  for (const s of candidates) {
    if (chosen.some(c => Math.hypot(c.x-s.x,c.z-s.z) < 170)) continue
    chosen.push(s)
    if (chosen.length >= count) break
  }
  return chosen
}
export const glassBreaks = speed => speed > 9

function box(w,h,d,color,x,y,z,opts={}) {
  const m = new T.Mesh(new T.BoxGeometry(w,h,d),
    new T.MeshStandardMaterial({color,roughness:opts.rough??.62,metalness:opts.metal??.08,
      transparent:!!opts.opacity,opacity:opts.opacity??1,emissive:opts.emissive??0x000000}))
  m.position.set(x,y,z)
  if (opts.ry) m.rotation.y = opts.ry
  m.frustumCulled = false
  return m
}
function label(text,color) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 128
  const g = canvas.getContext('2d')
  g.fillStyle = 'rgba(8,10,16,.72)'; g.beginPath(); g.roundRect(56,18,400,92,24); g.fill()
  g.fillStyle = color; g.font = '800 52px system-ui,sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text.toUpperCase(),256,66)
  const sprite = new T.Sprite(new T.SpriteMaterial({
    map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false}))
  sprite.scale.set(22,5.5,1)
  return sprite
}

export function createInteriors(ctx,{motor,respawn}) {
  const summit = ctx.summit?.position ?? [0,420,0]
  const nearby = []
  const found = motor.geo.query(summit[0]-650,summit[2]-650,summit[0]+650,summit[2]+650,nearby)
  const roofs = chooseRoofs(found,summit)
  const buildings = []
  let nextId = 920000
  const accents = [0xe01b2f,0x2563eb,0xf59e0b,0x7c3aed]
  const accentCss = ['#ff5a6e','#6ea8ff','#ffb84d','#c4a1ff']

  roofs.forEach((roof,index) => {
    const type = INTERIOR_TYPES[index%INTERIOR_TYPES.length]
    const W = Math.min(19,roof.w-5), D = Math.min(15,roof.d-5), H = 4.4
    const cx = roof.x, cz = roof.z, floorY = roof.maxY+.08
    const group = new T.Group()
    const colliders = [], panes = []
    const solid = (x,y,z,w,h,d,tag='building') => {
      colliders.push({id:nextId++,x,y,z,w,h,d,yaw:0,vx:0,vy:0,vz:0,tag,grip:true,roof:true})
    }
    const add = (mesh,collide=true,tag) => {
      group.add(mesh)
      if (collide) {
        const s = mesh.geometry.parameters
        solid(mesh.position.x,mesh.position.y,mesh.position.z,s.width,s.height,s.depth,tag)
      }
      return mesh
    }
    const wall = 0xd8d2c4, trim = accents[index]
    // Floor and roof (roof has a hatch gap over the stairs, NE corner).
    add(box(W,.25,D,0x6b4a35,cx,floorY,cz))
    add(box(W-.6,.08,D-.6,0x9a7b5f,cx,floorY+.16,cz),false)
    const hatchW = 4.6
    add(box(W-hatchW,.28,D,0x2b2f36,cx-hatchW/2,floorY+H,cz))
    add(box(hatchW,.28,D-4.6,0x2b2f36,cx+W/2-hatchW/2,floorY+H,cz-2.3))
    // Walls: south with door gap, others with window gaps filled by glass.
    const wy = floorY+H/2
    add(box(W/2-1.2,H,.35,wall,cx-W/4-.6,wy,cz+D/2))
    add(box(W/2-1.2,H,.35,wall,cx+W/4+.6,wy,cz+D/2))
    add(box(2.4,H-3.1,.35,wall,cx,floorY+3.1+(H-3.1)/2,cz+D/2))
    add(box(W,1.0,.35,wall,cx,floorY+.5,cz-D/2))
    add(box(W,H-2.9,.35,wall,cx,floorY+2.9+(H-2.9)/2,cz-D/2))
    for (const side of [-1,1]) {
      add(box(.35,1.0,D,wall,cx+side*W/2,floorY+.5,cz))
      add(box(.35,H-2.9,D,wall,cx+side*W/2,floorY+2.9+(H-2.9)/2,cz))
      add(box(.35,1.9,2.2,wall,cx+side*W/2,floorY+1.95,cz-D/2+1.1))
      add(box(.35,1.9,2.2,wall,cx+side*W/2,floorY+1.95,cz+D/2-1.1))
    }
    // Breakable glass panes.
    const pane = (x,z,w,d) => {
      const mesh = box(w,1.9,d,0x9fd4e8,x,floorY+1.95,z,{opacity:.38,rough:.08,metal:.3})
      group.add(mesh)
      const collider = {id:nextId++,x,y:floorY+1.95,z,w,h:1.9,d,yaw:0,vx:0,vy:0,vz:0,
        tag:'glass',grip:false,roof:false}
      colliders.push(collider)
      panes.push({mesh,collider,broken:false,x,z,y:floorY+1.95})
    }
    pane(cx,cz-D/2,W-1,.12)
    pane(cx-W/2,cz,.12,D-4.4)
    pane(cx+W/2,cz,.12,D-4.4)
    // Accent band, sign, beacon, label.
    add(box(W+.3,.5,D+.3,trim,cx,floorY+H-.35,cz),false)
    const sign = label(type,accentCss[index])
    sign.position.set(cx,floorY+H+5.5,cz)
    group.add(sign)
    const beacon = new T.Mesh(new T.CylinderGeometry(.55,.55,90,12,1,true),
      new T.MeshBasicMaterial({color:trim,transparent:true,opacity:.16,
        blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
    beacon.position.set(cx,floorY+H+45,cz); beacon.frustumCulled = false
    group.add(beacon)
    // Stairs up to the hatch along the east wall.
    for (let i=0;i<9;i++) {
      const y = floorY+.35+i*(H/9)
      add(box(2.2,.22,1.05,0x8a6a4a,cx+W/2-1.6,y,cz+D/2-2.2-i*1.02))
    }
    // Elevator cab, SW corner, plus street kiosk at the building base.
    const lift = {x:cx-W/2+2.1,z:cz+D/2-2.1}
    add(box(3.4,H,.3,0x3a4048,lift.x,wy,lift.z-1.7))
    add(box(.3,H,3.4,0x3a4048,lift.x-1.7,wy,lift.z))
    add(box(3.4,.18,3.4,0x22262e,lift.x,floorY+H-.1,lift.z),false)
    const liftLight = box(2.4,.08,.5,0xfff2c4,lift.x,floorY+H-.35,lift.z,{emissive:0x665522})
    group.add(liftLight)
    const street = {x:roof.x+roof.w/2+7,z:roof.z}
    const kiosk = new T.Group()
    kiosk.add(box(4.2,3.6,4.2,0x2e3440,street.x,1.8,street.z))
    kiosk.add(box(4.6,.4,4.6,trim,street.x,3.8,street.z))
    const kioskSign = label(type+' lift',accentCss[index])
    kioskSign.scale.set(15,3.75,1); kioskSign.position.set(street.x,6.4,street.z)
    kiosk.add(kioskSign)
    group.add(kiosk)
    solid(street.x,1.8,street.z,4.2,3.6,4.2)
    // Furniture by type.
    const furn = (w,h,d,color,dx,dz,dy=0) =>
      add(box(w,h,d,color,cx+dx,floorY+.2+h/2+dy,cz+dz))
    if (type === 'Apartment') {
      furn(3.6,.85,1.3,0x33526b,-3.5,-D/2+2.2)          // sofa
      furn(3.8,1.9,.18,0x0a0e14,-3.5,-D/2+4.4,1.0)      // TV
      furn(3.2,.75,4.4,0xe8e2d4,W/2-4.6,-D/2+3.4)       // bed
      furn(5.5,1.05,1.1,0x4a4238,-W/2+4.6,D/2-1.6)      // kitchen
      furn(2.6,.78,1.5,0x7a5a3d,1.5,1.8)                // table
      furn(.7,1.7,.7,0x2e6b3e,-W/2+1.4,-D/2+1.4)        // plant
    } else if (type === 'Office') {
      for (let i=0;i<3;i++) {
        furn(3.4,.78,1.5,0x5a4632,-4.5+i*4.5,-1.5)
        furn(1.5,1.0,.12,0x0a1420,-4.5+i*4.5,-2.1,.75)
        furn(.75,.9,.75,0x22262e,-4.5+i*4.5,-.2)
      }
      furn(6,2.2,.35,0xf2f2ee,0,-D/2+1.2,1.0)           // whiteboard
      furn(1.1,2.3,4.5,0x6b4a35,-W/2+1.5,2.5)           // shelves
    } else if (type === 'Cafe') {
      furn(7,1.12,1.4,0x6b3a24,0,-D/2+2.0)              // counter
      furn(5.5,1.5,.2,0x1c1c22,0,-D/2+1.0,1.7)          // menu
      for (const [dx,dz] of [[-5,1.5],[0,2.6],[5,1.5],[-2.5,5],[3,5.2]]) {
        const top = new T.Mesh(new T.CylinderGeometry(.95,.95,.12,18),
          new T.MeshStandardMaterial({color:0xe8e0d0,roughness:.5}))
        top.position.set(cx+dx,floorY+1.0,cz+dz); top.frustumCulled = false
        group.add(top); solid(cx+dx,floorY+.65,cz+dz,1.7,1.05,1.7,'prop')
      }
      furn(.8,1.9,.8,0x2e6b3e,W/2-1.6,-D/2+1.6)
    } else {
      furn(4.6,.9,1.6,0x3b2d4f,-3,-D/2+2.6)              // lounge
      furn(4.8,1.12,1.5,0x241a30,3.8,D/2-2.0)           // bar
      furn(4.4,.95,2.3,0x14532d,.5,.8)                  // pool table
      furn(2.6,1.8,.5,0x4a3226,-W/2+2.2,1.5)            // fireplace
      furn(3.6,2.0,.16,0xc8102e,2,-D/2+1.1,1.1)         // art
    }
    // Ceiling lights + interior point light.
    for (const dx of [-W/4,W/4]) group.add(box(2.6,.09,1.1,0xfff2c4,cx+dx,floorY+H-.25,cz,{emissive:0x776633}))
    const light = new T.PointLight(0xffe2b0,0,34,1.6)
    light.position.set(cx,floorY+H-.7,cz)
    group.add(light)
    // One resident/worker wandering inside.
    const npc = new T.Group()
    const body = box(.46,.78,.27,trim,0,1.1,0); npc.add(body)
    const head = new T.Mesh(new T.SphereGeometry(.17,12,10),
      new T.MeshStandardMaterial({color:0xc68642,roughness:.65}))
    head.position.y = 1.68; head.frustumCulled = false; npc.add(head)
    for (const side of [-1,1]) npc.add(box(.16,.78,.19,0x1f2937,side*.13,.4,0))
    npc.position.set(cx,floorY+.2,cz)
    group.add(npc)
    ctx.scene.add(group)
    buildings.push({type,group,colliders,panes,light,npc,
      centre:{x:cx,z:cz},floorY,W,D,lift,street,
      npcTarget:null,npcWait:0,beacon})
  })

  let liftCooldown = 0, elapsed = 0
  const shards = []
  function breakPane(pane,player) {
    pane.broken = true
    pane.mesh.visible = false
    const at = pane.collider
    for (let i=0;i<14;i++) {
      const shard = box(.16,.24,.03,0xcfeaf5,pane.x,pane.y,pane.z,{opacity:.75})
      ctx.scene.add(shard)
      shards.push({mesh:shard,vx:(Math.random()-.5)*5,vy:Math.random()*3,vz:(Math.random()-.5)*5,life:1.1})
    }
    return at
  }
  function step(dt,player,action,input,lamp=0) {
    elapsed += dt; liftCooldown -= dt
    for (const b of buildings) {
      b.light.intensity = 14+46*lamp
      b.beacon.material.opacity = .10+.08*Math.sin(elapsed*2.4)
      // Resident wander.
      const npc = b.npc
      if (!b.npcTarget || b.npcWait > 0) {
        b.npcWait -= dt
        if (b.npcWait <= 0)
          b.npcTarget = {x:b.centre.x+(Math.random()-.5)*(b.W-5),
            z:b.centre.z+(Math.random()-.5)*(b.D-5)}
      } else {
        const dx = b.npcTarget.x-npc.position.x, dz = b.npcTarget.z-npc.position.z
        const d = Math.hypot(dx,dz)
        if (d < .4) { b.npcTarget = null; b.npcWait = 1.5+Math.random()*3 }
        else {
          npc.position.x += dx/d*1.25*dt; npc.position.z += dz/d*1.25*dt
          npc.rotation.y = Math.atan2(dx,dz)
          npc.position.y = b.floorY+.2+Math.abs(Math.sin(elapsed*7))*.045
        }
      }
      // Breakable glass.
      for (const pane of b.panes) {
        if (pane.broken) continue
        const d = Math.hypot(player.x-pane.x,player.y+.9-pane.y,player.z-pane.z)
        if (d < 1.15 && glassBreaks(motor.velocity.length())) breakPane(pane,player)
      }
      // Elevator: jump inside the cab to ride down; jump at the street
      // kiosk to ride up.
      if (liftCooldown <= 0 && input?.jumpDown) {
        const inCab = Math.abs(player.x-b.lift.x) < 1.7 && Math.abs(player.z-b.lift.z) < 1.7 &&
          Math.abs(player.y-b.floorY) < 2.2
        const atKiosk = Math.hypot(player.x-b.street.x,player.z-b.street.z) < 4.6 && player.y < 5
        if (inCab) {
          respawn([b.street.x+4.5,.15,b.street.z],motor.yaw)
          liftCooldown = 1.2
        } else if (atKiosk) {
          respawn([b.lift.x,b.floorY+.25,b.lift.z],motor.yaw)
          liftCooldown = 1.2
        }
      }
    }
    for (let i=shards.length-1;i>=0;i--) {
      const s = shards[i]; s.life -= dt; s.vy -= 18*dt
      s.mesh.position.x += s.vx*dt; s.mesh.position.y += s.vy*dt; s.mesh.position.z += s.vz*dt
      s.mesh.rotation.x += dt*7; s.mesh.rotation.z += dt*5
      if (s.life <= 0) { ctx.scene.remove(s.mesh); shards.splice(i,1) }
    }
  }
  function shapes() {
    const out = []
    for (const b of buildings)
      for (const c of b.colliders)
        if (!(c.tag === 'glass' && b.panes.some(p => p.collider === c && p.broken))) out.push(c)
    return out
  }
  return {step,shapes,buildings}
}

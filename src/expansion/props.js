import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {densityScale} from './settings.js'
import {suitTextures} from '../player/suit-material.js'
import {poseFigure,envTexture} from './npc-figure.js'
import {releaseGeometry,releaseTexture} from '../render/release.js'
export {envTexture}

// Street props layered over the native cities: bus stops with waiting
// people, simple parked cars (static, deliberately outside the native
// traffic system — no routes, no reactions, just a collider so the
// player can land on one), cone clusters, varied streetlights, zebra
// crossings where pedestrians actually cross, and pigeons/birds that
// scatter. Placement is validated by streetlife.js against the real
// colliders (the `place` callback); this module only builds, pools,
// recycles and animates. Everything is pooled and density-capped so
// props never become a per-frame allocation or draw-call problem.

const rand = (a,b) => a+Math.random()*(b-a)
const pick = list => list[Math.floor(Math.random()*list.length)]
const clamp = (v,a,b) => Math.min(b,Math.max(a,v))

// Caps by density setting. Structures follow the people setting,
// parked cars/cones the traffic setting; lamps are environment and
// stay (capped) even at low density. `low` is the phone/low-GPU cap.
export function propCounts(settings,low=false) {
  const people = densityScale(settings.people)
  const traffic = densityScale(settings.traffic)
  const cap = n => Math.round(n*(low?.45:1))
  return {
    busStops:cap(4*people),
    parked:cap(10*traffic),
    coneClusters:cap(5*traffic),
    // The native cities already light every street; these are the
    // varied extras, and at 14 pooled around the player they doubled
    // the lamp density on top of the native rows.
    lamps:cap(8),
    pigeonFlocks:cap(3*people),
    birds:cap(7*people),
    // Sourced NYC street dressing (Polyfork kit, lazy chunk).
    carts:cap(3*people),
    newsstands:cap(2*people),
    // Decimated Sketchfab LOD slices (lazy chunk, fallbacks retained).
    dumpsters:cap(2),hydrants:cap(3),trashcans:cap(3),
    scaffolds:cap(3),
    steamVents:cap(3),
    crosswalks:6
  }
}

const unitBox = new T.BoxGeometry(1,1,1)
const unitRound = new RoundedBoxGeometry(1,1,1,2,.07)
const unitSphere = new T.SphereGeometry(1,14,10)
const unitCyl = new T.CylinderGeometry(1,1,1,14)
const unitPlane = new T.PlaneGeometry(1,1)


// Tileable micro-grain (normal + roughness) generated once on a canvas:
// breaks up flat CG surfaces (tyres, concrete, cloth, dirty paint)
// without shipping a texture. In node/tests there is no document, so
// materials simply build without maps. Real sourced micro-surface
// where it reads better: the CC0 ambientCG Fabric085/Leather009/
// Metal032 normal tiles already embedded for the suits
// (src/player/suit-material.js, see ASSET-LICENCES.md) are reused for
// cloth/leather/brushed-metal finishes via suitNormal() below.
let grainMaps = undefined
function grain() {
  if (grainMaps !== undefined) return grainMaps
  grainMaps = null
  if (typeof document === 'undefined') return grainMaps
  const n = 128
  // Deterministic tileable value noise, a few octaves.
  let seed = 987654321
  const rnd = () => (seed = (seed*16807)%2147483647)/2147483647
  const grids = [4,8,16,32].map(cells => {
    const g = new Float32Array(cells*cells)
    for (let i=0;i<g.length;i++) g[i] = rnd()
    return {cells,g}
  })
  const height = new Float32Array(n*n)
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    let v = 0, amp = .55
    for (const {cells,g} of grids) {
      const fx = x/n*cells, fy = y/n*cells
      const x0 = Math.floor(fx), y0 = Math.floor(fy)
      const tx = fx-x0, ty = fy-y0, sx = tx*tx*(3-2*tx), sy = ty*ty*(3-2*ty)
      const at = (cx,cy) => g[((cy%cells+cells)%cells)*cells+
        ((cx%cells+cells)%cells)]
      v += amp*((at(x0,y0)*(1-sx)+at(x0+1,y0)*sx)*(1-sy)+
        (at(x0,y0+1)*(1-sx)+at(x0+1,y0+1)*sx)*sy)
      amp *= .55
    }
    height[y*n+x] = v
  }
  const mk = draw => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = n
    const ctx = canvas.getContext('2d')
    const img = ctx.createImageData(n,n)
    draw(img.data)
    ctx.putImageData(img,0,0)
    const tex = new T.CanvasTexture(canvas)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.repeat.set(3,3)
    tex.anisotropy = 4
    releaseTexture(tex)
    return tex
  }
  const at = (x,y) => height[((y%n+n)%n)*n+((x%n+n)%n)]
  grainMaps = {
    normal:mk(d => {
      for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
        const dx = (at(x-1,y)-at(x+1,y))*2.2
        const dy = (at(x,y+1)-at(x,y-1))*2.2
        const inv = 1/Math.hypot(dx,dy,1), i = (y*n+x)*4
        d[i] = (dx*inv*.5+.5)*255; d[i+1] = (dy*inv*.5+.5)*255
        d[i+2] = (inv*.5+.5)*255; d[i+3] = 255
      }
    }),
    rough:mk(d => {
      for (let i=0;i<n*n;i++) {
        const v = 185+Math.round(height[i]*70)
        d[i*4] = d[i*4+1] = d[i*4+2] = v; d[i*4+3] = 255
      }
    }),
  }
  return grainMaps
}
// CC0 ambientCG normal tile (fabric/leather/metal) shared with the
// suits; null outside a browser. RGB is the normal, alpha roughness,
// so only normalMap use is valid here.
export function suitNormal(kind) {
  if (typeof Image === 'undefined') return null
  try { return suitTextures()[kind] ?? null } catch { return null }
}

// Soft radial contact-shadow blob: these props cast no shadow-map
// shadows in game, so without this they float. One shared texture,
// one plane per prop/person, replaces the old hard shadow skirt.
let blobTex = null
export function contactShadow(w,d,opacity=.34) {
  if (!blobTex) {
    const n = 64, data = new Uint8Array(n*n*4)
    for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
      const dist = Math.hypot(x-n/2,y-n/2)/(n/2)
      const i = (y*n+x)*4
      data[i+3] = Math.max(0,1-dist)**1.8*255
    }
    blobTex = new T.DataTexture(data,n,n)
    blobTex.needsUpdate = true
    releaseTexture(blobTex)
  }
  const m = new T.Mesh(unitPlane,new T.MeshBasicMaterial({
    map:blobTex,color:0x000000,transparent:true,opacity,
    depthWrite:false}))
  m.rotation.x = -Math.PI/2
  m.scale.set(w,d,1)
  m.position.y = .015
  m.renderOrder = 1
  return m
}

let glowTex = null
export function glowTexture() {
  if (!glowTex) {
    const n = 64, data = new Uint8Array(n*n*4)
    for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
      const d = Math.hypot(x-n/2,y-n/2)/(n/2)
      const i = (y*n+x)*4
      data[i] = data[i+1] = data[i+2] = 255
      data[i+3] = Math.max(0,1-d)**2.4*255
    }
    glowTex = new T.DataTexture(data,n,n)
    glowTex.needsUpdate = true
    releaseTexture(glowTex)
  }
  return glowTex
}

// Canvas decal texture helper (posters, plates, door lines, worn
// paint): drawn once, shared, transparent where not painted.
export function canvasTexture(w,h,draw) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  draw(canvas.getContext('2d'),w,h)
  const tex = new T.CanvasTexture(canvas)
  tex.anisotropy = 4
  tex.colorSpace = T.SRGBColorSpace
  releaseTexture(tex)
  return tex
}
export function decalPlane(w,h,tex,opacity=1) {
  const m = new T.Mesh(unitPlane,new T.MeshStandardMaterial({
    map:tex,transparent:true,opacity,roughness:.55,metalness:0,
    polygonOffset:true,polygonOffsetFactor:-2,depthWrite:false,
    envMap:envTexture(),envMapIntensity:.25}))
  m.scale.set(w,h,1)
  m.renderOrder = 2
  return m
}

const matCache = new Map()
function mat(color,roughness=.6,metalness=0) {
  const key = `${color}/${roughness}/${metalness}`
  if (!matCache.has(key)) {
    const maps = grain()
    const m = new T.MeshStandardMaterial({color,roughness,metalness,
      envMap:envTexture(),
      // Dielectrics get a whisper of sky, metals a real reflection.
      envMapIntensity:metalness > .25 ? .95 : .38})
    if (maps && roughness >= .5) {
      m.normalMap = maps.normal
      m.normalScale = new T.Vector2(
        roughness >= .8 ? .32 : .16,roughness >= .8 ? .32 : .16)
      m.roughnessMap = maps.rough
    }
    matCache.set(key,m)
  }
  return matCache.get(key)
}
function part(geo,w,h,d,color,x=0,y=0,z=0,roughness=.6,metalness=0) {
  const m = new T.Mesh(geo,mat(color,roughness,metalness))
  m.scale.set(w,h,d); m.position.set(x,y,z); return m
}
const carColours = [0x8f979e,0x23272c,0xdfe3e6,0x6e1f24,0x27435f,0x2c4a3a,
  0x5d4630,0x3d3550,0x2a5a5e,0x8a5a2b,0x3a4552,0x7d2a2a,0x39584a,0xa87c34,
  0x565d63,0x71363a]

// A simple parked car as data + mesh. Types vary the silhouette
// (sedan/hatch/van/pickup); wheels, glass, lights and mirrors sell it
// at street distance. Forward is +z, footprint ~1.85 x 4.4 m.
export const CAR_TYPES = ['sedan','sedan','hatch','van','pickup','estate']
export function parkedCarSpec(rolls) {
  const r = i => rolls[i%rolls.length]
  const pickFrom = (list,i) => list[Math.floor(r(i)*list.length)%list.length]
  return {type:pickFrom(CAR_TYPES,0),color:pickFrom(carColours,1),
    length:4.1+r(2)*.7,width:1.78+r(3)*.16,roofRack:r(4)<.18,
    dirty:r(5)<.3}
}
// Car paint/glass: dielectric (metalness 0) with env reflection is
// what real clearcoat/glass does; metalness without an env map was
// just black. Dirty cars get grain roughness variation.
const paintCache = new Map()
function paintMat(color,dirty) {
  const key = `${color}/${dirty}`
  if (!paintCache.has(key)) {
    const m = new T.MeshStandardMaterial({color,
      roughness:dirty ? .52 : .29,metalness:0,
      envMap:envTexture(),envMapIntensity:dirty ? .55 : .95})
    const maps = grain()
    if (dirty && maps) m.roughnessMap = maps.rough
    paintCache.set(key,m)
  }
  return paintCache.get(key)
}
let glassMat = null
function carGlass() {
  glassMat ??= new T.MeshStandardMaterial({color:0x0c141d,
    roughness:.08,metalness:0,envMap:envTexture(),envMapIntensity:1.25,
    emissive:0x0a141f,emissiveIntensity:.28})
  return glassMat
}
function paintPart(geo,w,h,d,spec,x,y,z) {
  const m = new T.Mesh(geo,paintMat(spec.color,spec.dirty))
  m.scale.set(w,h,d); m.position.set(x,y,z); return m
}
function glassPart(w,h,d,x,y,z) {
  const m = new T.Mesh(unitRound,carGlass())
  m.scale.set(w,h,d); m.position.set(x,y,z); return m
}

// Painted-on detail (door shut-lines, handles, grille, lamps, plate)
// as shared canvas decals: far more realistic than slab sides and
// box lamps, and cheaper in meshes than modelling each piece.
const carTexCache = new Map()
function carTexture(kind,type,variant=0) {
  const key = `${kind}/${type}/${variant}`
  if (carTexCache.has(key)) return carTexCache.get(key)
  const plate = ['KXR-418','MNT-207','BKL-935','SVN-664'][variant%4]
  const tex = canvasTexture(512,160,(ctx,w,h) => {
    ctx.clearRect(0,0,w,h)
    if (kind === 'side') {
      // Shoulder crease + lower shading + sill.
      ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(0,26,w,3)
      const grad = ctx.createLinearGradient(0,h*.55,0,h)
      grad.addColorStop(0,'rgba(0,0,0,0)')
      grad.addColorStop(1,'rgba(0,0,0,.42)')
      ctx.fillStyle = grad; ctx.fillRect(0,h*.55,w,h*.45)
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0,h-14,w,14)
      // Door outlines + handles (van/pickup get fewer).
      ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 3
      const doors = type === 'van' || type === 'pickup'
        ? [[.52,.78]] : [[.30,.52],[.54,.76]]
      for (const [a,b] of doors) {
        ctx.strokeRect(w*a,14,w*(b-a),h-34)
        ctx.fillStyle = 'rgba(0,0,0,.55)'
        ctx.fillRect(w*b-52,34,34,7)
      }
      // Fuel flap + side indicator.
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(w*.86,52,13,0,7); ctx.stroke()
      ctx.fillStyle = 'rgba(245,158,11,.9)'; ctx.fillRect(w*.20,44,16,8)
    } else if (kind === 'front') {
      // Grille, headlamps with lens detail, intake, plate.
      ctx.fillStyle = 'rgba(10,12,16,.92)'
      ctx.beginPath(); ctx.roundRect(w*.34,34,w*.32,44,10); ctx.fill()
      ctx.fillStyle = 'rgba(190,200,210,.5)'
      for (let i=0;i<4;i++) ctx.fillRect(w*.36,42+i*10,w*.28,3)
      for (const s of [0,1]) {
        const x = s ? w*.78 : w*.04
        const lamp = ctx.createLinearGradient(x,0,x+w*.18,0)
        lamp.addColorStop(0,'#dbe7f2'); lamp.addColorStop(1,'#8fa8bc')
        ctx.fillStyle = lamp
        ctx.beginPath(); ctx.roundRect(x,30,w*.18,38,12); ctx.fill()
        ctx.fillStyle = 'rgba(255,244,200,.95)'
        ctx.beginPath(); ctx.arc(x+w*.06,49,13,0,7); ctx.fill()
        ctx.fillStyle = 'rgba(245,158,11,.9)'
        ctx.fillRect(s ? x+w*.145 : x+4,36,12,26)
      }
      ctx.fillStyle = 'rgba(8,10,13,.9)'
      ctx.beginPath(); ctx.roundRect(w*.22,104,w*.56,34,8); ctx.fill()
      ctx.fillStyle = '#eef1f4'
      ctx.beginPath(); ctx.roundRect(w*.415,86,w*.17,30,4); ctx.fill()
      ctx.fillStyle = '#1d4ed8'; ctx.fillRect(w*.415,86,14,30)
      ctx.fillStyle = '#17202b'; ctx.font = '700 21px system-ui,sans-serif'
      ctx.textAlign = 'center'; ctx.fillText(plate,w*.515,108)
    } else { // rear
      for (const s of [0,1]) {
        const x = s ? w*.80 : w*.02
        const lamp = ctx.createLinearGradient(x,0,x+w*.18,0)
        lamp.addColorStop(0,'#991b1b'); lamp.addColorStop(.6,'#dc2626')
        lamp.addColorStop(1,'#7f1d1d')
        ctx.fillStyle = lamp
        ctx.beginPath(); ctx.roundRect(x,28,w*.18,34,10); ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,.35)'
        ctx.fillRect(x+8,36,w*.18-16,5)
      }
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(w*.2,66,w*.6,4)
      ctx.fillStyle = '#eef1f4'
      ctx.beginPath(); ctx.roundRect(w*.415,78,w*.17,30,4); ctx.fill()
      ctx.fillStyle = '#1d4ed8'; ctx.fillRect(w*.415,78,14,30)
      ctx.fillStyle = '#17202b'; ctx.font = '700 21px system-ui,sans-serif'
      ctx.textAlign = 'center'; ctx.fillText(plate,w*.515,100)
      ctx.fillStyle = 'rgba(8,10,13,.85)'
      ctx.beginPath(); ctx.roundRect(w*.16,122,w*.68,26,8); ctx.fill()
      ctx.fillStyle = '#6b7280'
      ctx.beginPath(); ctx.arc(w*.80,135,10,0,7); ctx.fill()
      ctx.fillStyle = '#111827'
      ctx.beginPath(); ctx.arc(w*.80,135,6,0,7); ctx.fill()
    }
  })
  carTexCache.set(key,tex)
  return tex
}
const unitCircle = new T.CircleGeometry(1,24)

export function makeParkedCar(spec=parkedCarSpec(
    Array.from({length:6},()=>Math.random()))) {
  const g = new T.Group(), L = spec.length, W = spec.width
  const bodyH = spec.type === 'van' ? .92 : .62
  g.add(paintPart(unitRound,W,bodyH,L,spec,0,.32+bodyH/2,0))
  g.add(contactShadow(W+1.1,L+.9,.42))
  if (spec.type === 'van') {
    g.add(paintPart(unitRound,W*.95,.72,L*.84,spec,0,1.42,-.18))
    const screen = glassPart(W*.88,.5,.07,0,1.5,-.18+L*.42+.015)
    screen.rotation.x = -.16; g.add(screen)
    g.add(glassPart(W*.86,.44,.06,0,1.5,-.18-L*.42-.015))
    for (const side of [-1,1])
      g.add(glassPart(.05,.4,L*.52,side*W*.475,1.54,.05))
  } else if (spec.type === 'pickup') {
    g.add(glassPart(W*.9,.56,L*.34,0,1.2,L*.17))
    g.add(paintPart(unitRound,W*.93,.09,L*.36,spec,0,1.52,L*.17))
    g.add(part(unitRound,W*.9,.3,L*.42,0x1c1917,0,.99,-L*.26,.92)) // bed
    g.add(part(unitBox,W*.82,.05,L*.36,0x292524,0,1.13,-L*.26,.95))
  } else {
    const cabL = spec.type === 'hatch' || spec.type === 'estate'
      ? L*.58 : L*.47
    const cabZ = spec.type === 'sedan' ? -.14 : -.32
    g.add(glassPart(W*.87,.48,cabL,0,1.17,cabZ))
    g.add(paintPart(unitRound,W*.89,.08,cabL*.9,spec,0,1.45,cabZ))
    for (const side of [-1,1]) { // A-pillars over the glass
      const a = paintPart(unitBox,.07,.54,.1,spec,side*W*.435,1.18,
        cabZ+cabL/2-.06)
      a.rotation.x = .32; g.add(a)
    }
  }
  if (spec.roofRack && spec.type !== 'pickup')
    g.add(part(unitRound,W*.62,.07,L*.36,0x35322e,0,
      spec.type === 'van' ? 1.84 : 1.58,-.25,.8))
  // Wheels: real 66 cm diameter (the old 1.24 m wheels were sunk
  // into the road), dark arch behind each so the body reads cut out.
  for (const sx of [-1,1]) for (const sz of [-1,1]) {
    const arch = new T.Mesh(unitCircle,mat(0x0b0d10,.95))
    arch.scale.setScalar(.405)
    arch.position.set(sx*(W/2+.004),.37,sz*(L/2-.88))
    arch.rotation.y = sx*Math.PI/2
    g.add(arch)
    const wheel = part(unitCyl,.33,.23,.33,0x141518,
      sx*(W/2-.06),.33,sz*(L/2-.88),.92)
    wheel.rotation.z = Math.PI/2; g.add(wheel)
    const hub = part(unitCyl,.152,.245,.152,0x7d838c,
      sx*(W/2-.06),.33,sz*(L/2-.88),.32,.85)
    hub.rotation.z = Math.PI/2; g.add(hub)
  }
  const variant = Math.abs(Math.round(spec.length*10))%4
  const front = decalPlane(W*.96,.52,carTexture('front',spec.type,variant))
  front.position.set(0,.6,L/2+.008); g.add(front)
  const rear = decalPlane(W*.96,.52,carTexture('rear',spec.type,variant))
  rear.position.set(0,.62,-L/2-.008); rear.rotation.y = Math.PI; g.add(rear)
  for (const side of [-1,1]) {
    const flank = decalPlane(L*.97,.6,carTexture('side',spec.type))
    flank.position.set(side*(W/2+.006),.62,0)
    flank.rotation.y = side*Math.PI/2
    g.add(flank)
    const mirror = paintPart(unitRound,.17,.1,.06,spec,
      side*(W/2+.08),1.14,L*.23)
    g.add(mirror)
  }
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,spec}
}

// Bus stop: shelter, bench, sign and ad panel. Faces +z (the road);
// waiting spots are along the bench/back panel.
const posterTexCache = []
function posterTexture() {
  if (!posterTexCache.length) {
    const designs = [
      ['#0f4c81','#f5c542','CITY','RIDE ALL DAY'],
      ['#7a1f2b','#f2e6d8','NIGHT','MARKET · FRI'],
      ['#14532d','#e8f3e2','PARK','CLEAN-UP SAT'],
      ['#23272c','#7dd3fc','SWING','THE CITY LINE'],
    ]
    for (const [bg,fg,big,small] of designs)
      posterTexCache.push(canvasTexture(256,384,(ctx,w,h) => {
        const grad = ctx.createLinearGradient(0,0,0,h)
        grad.addColorStop(0,bg); grad.addColorStop(1,'#101216')
        ctx.fillStyle = grad; ctx.fillRect(0,0,w,h)
        ctx.fillStyle = fg
        ctx.beginPath(); ctx.arc(w*.72,h*.26,58,0,7); ctx.fill()
        // Skyline silhouette with lit windows.
        ctx.fillStyle = 'rgba(8,10,16,.72)'
        let px = 0, seed = bg.length*7919
        const rnd = () => (seed=(seed*16807)%2147483647)/2147483647
        while (px < w) {
          const bw = 18+rnd()*44, bh = 40+rnd()*110
          ctx.fillRect(px,h*.62-bh,bw,bh)
          ctx.fillStyle = 'rgba(255,232,175,.85)'
          for (let wy=h*.62-bh+8; wy<h*.62-8; wy+=12)
            for (let wx=px+5; wx<px+bw-5; wx+=11)
              if (rnd()<.45) ctx.fillRect(wx,wy,4,6)
          ctx.fillStyle = 'rgba(8,10,16,.72)'
          px += bw+3
        }
        ctx.fillStyle = 'rgba(255,255,255,.16)'
        for (let i=0;i<5;i++) ctx.fillRect(0,h*.52+i*16,w,5)
        ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 4
        ctx.strokeRect(6,6,w-12,h-12)
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'
        ctx.font = '900 54px system-ui,sans-serif'
        ctx.fillText(big,20,h*.72)
        ctx.font = '700 25px system-ui,sans-serif'
        ctx.fillStyle = fg; ctx.fillText(small,22,h*.72+40)
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(0,h-26,w,26)
      }))
  }
  return pick(posterTexCache)
}
let busSignTex = null, woodTex = null
export function makeBusStop() {
  const g = new T.Group()
  const frame = 0x2b3138
  for (const x of [-1.9,1.9]) for (const z of [-.55,.55])
    g.add(part(unitCyl,.045,2.5,.045,frame,x,1.25,z,.42,.65))
  const roof = part(unitRound,4.35,.09,1.55,0x3a434e,0,2.56,0,.45,.35)
  roof.rotation.x = .045; g.add(roof)
  g.add(part(unitBox,4.35,.15,.06,0x14648f,0,2.43,.74,.5)) // route stripe
  const glass = new T.MeshStandardMaterial({color:0xa8c4d4,transparent:true,
    opacity:.16,roughness:.06,metalness:0,envMap:envTexture(),
    envMapIntensity:.7,side:T.DoubleSide,depthWrite:false})
  const back = new T.Mesh(unitPlane,glass)
  back.scale.set(3.85,1.72,1); back.position.set(0,1.34,-.55); g.add(back)
  const side = new T.Mesh(unitPlane,glass)
  side.scale.set(1.1,1.72,1); side.position.set(-1.9,1.34,0)
  side.rotation.y = Math.PI/2; g.add(side)
  for (const x of [-.95,0,.95]) // glazing mullions
    g.add(part(unitBox,.05,1.72,.05,frame,x,1.34,-.55,.42,.65))
  g.add(part(unitBox,3.9,.06,.06,frame,0,.5,-.55,.42,.65)) // sill rail
  // Bench: wood-slat texture over a rounded slab, steel legs.
  woodTex ??= canvasTexture(256,64,(ctx,w,h) => {
    ctx.fillStyle = '#7a5636'; ctx.fillRect(0,0,w,h)
    for (let i=0;i<46;i++) {
      ctx.fillStyle = `rgba(${40+Math.random()*50|0},26,12,${.12+Math.random()*.2})`
      ctx.fillRect(0,Math.random()*h,w,1.6)
    }
    ctx.fillStyle = 'rgba(0,0,0,.55)'
    ctx.fillRect(0,h/3,w,3); ctx.fillRect(0,2*h/3,w,3)
    ctx.fillStyle = 'rgba(255,220,175,.28)'
    ctx.fillRect(0,h/3+3,w,2); ctx.fillRect(0,2*h/3+3,w,2)
    ctx.fillStyle = 'rgba(30,20,12,.6)'
    for (const x of [24,w/2,w-24]) for (const y of [h/6,h/2,5*h/6]) {
      ctx.beginPath(); ctx.arc(x,y,3,0,7); ctx.fill()
    }
  })
  const bench = new T.Mesh(unitRound,new T.MeshStandardMaterial({
    map:woodTex,color:0xb99b78,roughness:.82,envMap:envTexture(),
    envMapIntensity:.25}))
  bench.scale.set(3.4,.08,.45); bench.position.set(0,.62,-.3); g.add(bench)
  for (const x of [-1.4,0,1.4])
    g.add(part(unitBox,.07,.6,.38,frame,x,.31,-.3,.45,.6))
  // Ad panel with a printed poster, and the stop sign on its own pole.
  g.add(part(unitRound,1.12,1.74,.1,frame,2.55,1.15,-.2,.45,.5))
  const poster = decalPlane(.98,1.56,posterTexture())
  poster.position.set(2.55,1.15,-.145); g.add(poster)
  g.add(part(unitCyl,.035,3,.035,frame,-2.7,1.5,.4,.42,.65))
  busSignTex ??= canvasTexture(160,208,(ctx,w,h) => {
    ctx.fillStyle = '#17457e'; ctx.fillRect(0,0,w,h)
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 6
    ctx.strokeRect(6,6,w-12,h-12)
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'
    ctx.font = '900 44px system-ui,sans-serif'; ctx.fillText('BUS',w/2,62)
    ctx.font = '700 25px system-ui,sans-serif'; ctx.fillText('STOP',w/2,98)
    ctx.fillStyle = '#f5c542'; ctx.fillRect(28,122,w-56,34)
    ctx.fillStyle = '#17202b'; ctx.font = '900 26px system-ui,sans-serif'
    ctx.fillText('7 · 12 · 24',w/2,148)
    ctx.fillStyle = '#fff'; ctx.font = '600 19px system-ui,sans-serif'
    ctx.fillText('CITY LINE',w/2,186)
  })
  g.add(part(unitBox,.62,.8,.04,frame,-2.7,2.75,.4,.45,.5))
  const sign = decalPlane(.58,.76,busSignTex)
  sign.position.set(-2.7,2.75,.425); g.add(sign)
  const signBack = decalPlane(.58,.76,busSignTex)
  signBack.position.set(-2.7,2.75,.375); signBack.rotation.y = Math.PI
  g.add(signBack)
  g.add(contactShadow(5.6,2.4,.3))
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return g
}

let coneTex = null
const coneBodyGeo = new T.CylinderGeometry(.032,.185,.62,14)
const coneBandGeo = new T.CylinderGeometry(.1,.132,.17,14)
export function makeConeCluster(n=4) {
  const g = new T.Group()
  // Grimy orange PVC: dirt streaks and scuffs painted once, shared.
  coneTex ??= canvasTexture(128,128,(ctx,w,h) => {
    ctx.fillStyle = '#c7511d'; ctx.fillRect(0,0,w,h)
    for (let i=0;i<70;i++) {
      ctx.fillStyle = `rgba(40,26,18,${.05+Math.random()*.22})`
      ctx.fillRect(Math.random()*w,Math.random()*h,2+Math.random()*5,
        6+Math.random()*30)
    }
    const grad = ctx.createLinearGradient(0,h*.7,0,h)
    grad.addColorStop(0,'rgba(0,0,0,0)')
    grad.addColorStop(1,'rgba(30,20,14,.55)')
    ctx.fillStyle = grad; ctx.fillRect(0,h*.7,w,h*.3)
  })
  const bodyMat = new T.MeshStandardMaterial({map:coneTex,
    color:0xe8e2da,roughness:.58,envMap:envTexture(),envMapIntensity:.4})
  // Retroreflective band: pale, slight emissive so it reads at dusk.
  const bandMat = new T.MeshStandardMaterial({color:0xf2f0ea,
    roughness:.35,emissive:0x8a8d90,emissiveIntensity:.18,
    envMap:envTexture(),envMapIntensity:.6})
  for (let i=0;i<n;i++) {
    const cone = new T.Group()
    cone.position.set(rand(-.35,.35),0,i*1.7+rand(-.3,.3))
    if (Math.random() < .18) { // one knocked over
      cone.rotation.z = Math.PI/2.1; cone.position.y = .16
    }
    cone.add(part(unitRound,.4,.045,.4,0x8a3d16,0,.023,0,.88))
    const body = new T.Mesh(coneBodyGeo,bodyMat)
    body.position.y = .36; cone.add(body)
    const band = new T.Mesh(coneBandGeo,bandMat)
    band.position.y = .39; cone.add(band)
    g.add(cone)
  }
  const blob = contactShadow(1.1,n*1.7+.6,.26)
  blob.position.z = (n-1)*.85
  g.add(blob)
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return g
}

// Streetlight variants: single arm, double arm, lantern post, modern
// blade. Head material is per-lamp so a few can flicker and all can
// follow the night factor; there are no real lights (perf).
export const LAMP_VARIANTS = ['arm','arm','double','lantern','modern']
export function makeStreetlight(variant=pick(LAMP_VARIANTS)) {
  const g = new T.Group()
  const pole = 0x2e3237, warm = variant === 'lantern' || Math.random() < .72
  const headMat = new T.MeshStandardMaterial({
    color:warm?0xffd9a0:0xdbeafe,emissive:warm?0xffb45e:0x9fc4ff,
    emissiveIntensity:.25,roughness:.4})
  const glowMat = new T.SpriteMaterial({map:glowTexture(),
    color:warm?0xffbe78:0xa8c8ff,transparent:true,opacity:0,
    blending:T.AdditiveBlending,depthWrite:false})
  const poolMat = new T.MeshBasicMaterial({map:glowTexture(),
    color:warm?0xffa95e:0x8fb4e8,transparent:true,opacity:0,
    blending:T.AdditiveBlending,depthWrite:false})
  const heads = []
  const head = (x,y,z,w=.62) => {
    const housing = part(unitRound,w,.09,.26,pole,x,y+.045,z,.45,.5)
    g.add(housing)
    const lens = new T.Mesh(unitPlane,headMat)
    lens.scale.set(w*.92,.2,1); lens.rotation.x = Math.PI/2
    lens.position.set(x,y-.005,z); g.add(lens)
    const glow = new T.Sprite(glowMat)
    glow.scale.setScalar(2.6); glow.position.set(x,y-.1,z); g.add(glow)
    heads.push({x,z})
    return lens
  }
  const height = variant === 'lantern' ? 4.2 : rand(5.6,7.4)
  g.add(part(unitCyl,.15,.55,.15,0x3a3f45,0,.27,0,.55,.45)) // base
  g.add(part(unitCyl,.065,height,.065,pole,0,height/2,0,.42,.6))
  if (variant === 'arm' || variant === 'double') {
    for (const dir of variant === 'double' ? [1,-1] : [1]) {
      const arm = part(unitCyl,.035,1.95,.035,pole,0,height-.18,dir*.92,.42,.6)
      arm.rotation.x = Math.PI/2-dir*.09; g.add(arm)
      head(0,height-.02,dir*1.82)
    }
  } else if (variant === 'lantern') {
    const globe = new T.Mesh(unitSphere,headMat)
    globe.scale.set(.14,.17,.14); globe.position.y = height+.14; g.add(globe)
    const glow = new T.Sprite(glowMat)
    glow.scale.setScalar(2.2); glow.position.y = height+.14; g.add(glow)
    heads.push({x:0,z:0})
    g.add(part(unitCyl,.19,.13,.19,pole,0,height+.36,0,.45,.5)) // cap
    g.add(part(unitCyl,.025,.3,.025,pole,0,height+.55,0,.45,.5)) // finial
    if (Math.random() < .5) // hanging basket
      g.add(part(unitSphere,.23,.15,.23,0x3d5226,.3,height-.75,0,.95))
  } else { // modern blade, cool LED
    g.add(part(unitBox,.07,.07,1.4,pole,0,height-.05,.65,.4,.6))
    head(0,height-.1,1.3,.95)
  }
  // Warm pool of light on the pavement at night (no real light).
  const pool = new T.Mesh(unitPlane,poolMat)
  pool.rotation.x = -Math.PI/2
  const pz = heads.reduce((a,h) => a+h.z,0)/heads.length
  pool.position.set(0,.025,pz)
  pool.scale.set(7.5,heads.length > 1 ? 11 : 7.5,1)
  pool.renderOrder = 1
  g.add(pool)
  if (Math.random() < .3) // banner on some poles
    g.add(part(unitBox,.04,1.5,.6,pick([0x6e2a30,0x2a435f,0x2c4a3a]),
      .3,height-1.5,0,.88))
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,headMat,glowMat,poolMat,variant,
    flicker:Math.random() < .12,phase:rand(0,20)}
}

// Zebra crossing stripes laid across a road. Local +z is the walking
// direction; stripes run across it.
let wornPaintTex = null
export function makeCrosswalk(width=3.4,length=12) {
  const g = new T.Group()
  // Worn road paint: chipped edges, tyre-polished streaks, asphalt
  // showing through. One shared texture, stripes stay separate meshes
  // so the pool can scale the crossing to the road.
  wornPaintTex ??= canvasTexture(256,96,(ctx,w,h) => {
    ctx.fillStyle = 'rgba(232,230,224,.96)'; ctx.fillRect(0,0,w,h)
    for (let i=0;i<95;i++) { // chips
      ctx.clearRect(Math.random()*w,Math.random()*h,
        2+Math.random()*6,1+Math.random()*3)
    }
    for (let i=0;i<15;i++) { // grey wear streaks along travel
      ctx.fillStyle = `rgba(70,72,76,${.08+Math.random()*.2})`
      ctx.fillRect(Math.random()*w,0,3+Math.random()*10,h)
    }
    ctx.fillStyle = 'rgba(60,58,54,.35)'
    ctx.fillRect(0,0,w,3); ctx.fillRect(0,h-3,w,3)
  })
  const paintMat = new T.MeshStandardMaterial({map:wornPaintTex,
    transparent:true,roughness:.94,metalness:0,
    polygonOffset:true,polygonOffsetFactor:-1,depthWrite:false,
    envMap:envTexture(),envMapIntensity:.18})
  const n = Math.max(3,Math.floor(length/1.15))
  for (let i=0;i<n;i++) {
    const stripe = new T.Mesh(unitPlane,paintMat)
    stripe.rotation.x = -Math.PI/2
    stripe.rotation.z = (i%3-1)*.012 // hand-laid, not laser straight
    stripe.scale.set(width,.62,1)
    stripe.position.set(0,.012,-length/2+.7+i*(length-1.4)/(n-1))
    stripe.renderOrder = 1
    g.add(stripe)
  }
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return g
}

// A pigeon: body, head that pecks, tail, wing pivots for the scatter
// flight. Forward +z.
export function makePigeon() {
  const g = new T.Group()
  const tone = pick([0x6b7280,0x4b5563,0x9ca3af,0x78716c,0xd8d3c8,0x374151])
  const wingTone = pick([0x565d66,0x3f4650,0x7d838c,0x5d564c])
  // Real pigeon size (~32 cm); the old bird was half a metre long.
  g.add(part(unitSphere,.082,.072,.135,tone,0,.115,0,.88)) // body
  g.add(part(unitSphere,.058,.06,.058,0x14665a,0,.165,.075,.32,.45)) // neck sheen
  const head = new T.Group(); head.position.set(0,.21,.115); g.add(head)
  head.add(part(unitSphere,.047,.05,.05,tone,0,.015,0,.85))
  head.add(part(unitBox,.014,.012,.038,0x3a3230,0,.008,.055,.6)) // beak
  const tail = part(unitBox,.075,.012,.15,wingTone,0,.13,-.16,.9)
  tail.rotation.x = .32; g.add(tail)
  const wings = []
  for (const side of [-1,1]) {
    const wing = new T.Group(); wing.position.set(side*.045,.16,0); g.add(wing)
    const blade = part(unitBox,.19,.01,.115,wingTone,side*.1,0,-.025,.88)
    blade.rotation.y = side*-.18
    wing.add(blade)
    wings.push(wing)
  }
  // No contact blob: pigeons scatter into flight and a shadow disc
  // would follow them into the air.
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false })
  return {group:g,head,wings}
}

// What a pigeon does about a threat (player landing/running close, a
// helicopter overhead). Pure for tests.
export function birdReaction({dist,threatHeight=0,landed=false}) {
  if (landed && dist < 16) return 'scatter'
  if (dist < 4.5 && threatHeight < 3) return 'scatter'
  if (dist < 8 && threatHeight < 3) return 'hop'
  return 'peck'
}

// Sourced NYC props (Polyfork New York City Kit, CC BY 4.0 mesh files;
// scripts/nyc-props.mjs). Geometry is a lazy chunk so the initial
// download is unchanged; pools fill in when it arrives.
let nycGeos = null, nycLoading = null
export function loadNycProps() {
  nycLoading ??= Promise.all([import('./nyc-props-data.js'),
    import('./sketchfab-lod-data.js').catch(()=>({SKETCHFAB_LOD:{}}))])
    .then(([{NYC_PROPS},{SKETCHFAB_LOD}]) => {
    const dec = (s,Type) => {
      const bin = atob(s), bytes = new Uint8Array(bin.length)
      for (let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i)
      return new Type(bytes.buffer)
    }
    nycGeos = {}
    for (const [name,d] of Object.entries({...NYC_PROPS,...SKETCHFAB_LOD})) {
      const q = dec(d.pos,Int16Array)
      const pos = new Float32Array(q.length)
      q.forEach((v,i) => pos[i] = v*d.scale)
      // Normals/colours stay quantized (normalized byte attributes,
      // as the city's batches use): expanding them to Float32 held
      // 24 bytes a vertex on CPU and card where 6 carry the same
      // values. The colour lift is baked into the byte (within half
      // a step of the float it replaces).
      const n8 = dec(d.nor,Int8Array)
      const c8 = dec(d.col,Uint8Array)
      // Vertex colours are linear-space in the GLB; lift slightly so
      // the props sit with the city's brighter grade.
      c8.forEach((v,i) => c8[i] =
        Math.round(Math.min(1,(v/255)**.82*1.12)*255))
      const geo = new T.BufferGeometry()
      geo.setAttribute('position',new T.BufferAttribute(pos,3))
      geo.setAttribute('normal',new T.BufferAttribute(n8,3,true))
      geo.setAttribute('color',new T.BufferAttribute(c8,3,true))
      geo.setIndex(new T.BufferAttribute(
        dec(d.idx,d.idx32?Uint32Array:Uint16Array),1))
      geo.computeBoundingSphere()
      // Pooled meshes share this geometry; its arrays drop at the
      // first upload and revisits reuse the GPU buffers.
      releaseGeometry(geo)
      nycGeos[name] = {geo,size:d.size}
    }
    return nycGeos
  }).catch(() => null)
  return nycLoading
}
const nycMat = () => new T.MeshStandardMaterial({vertexColors:true,
  roughness:.82,metalness:.05,envMap:envTexture(),envMapIntensity:.35})
let sharedNycMat = null
export function makeNycProp(name) {
  const entry = nycGeos?.[name]
  if (!entry) return null
  sharedNycMat ??= nycMat()
  const g = new T.Group()
  const mesh = new T.Mesh(entry.geo,sharedNycMat)
  g.add(mesh)
  const [w,,d] = entry.size
  g.add(contactShadow(w*1.5,d*1.5,.3))
  g.userData.size = entry.size
  return g
}
// Iconic NYC steam stack: orange/white striped vent pipe with a
// rising sprite plume. Plume sprites are pooled in the group and
// animated by the prop stepper (item.steam).
export function makeSteamVent() {
  const g = new T.Group()
  const stack = part(unitCyl,.34,1.5,.34,0xd8d3c8,0,.75,0,.7)
  g.add(stack)
  for (let i=0;i<3;i++)
    g.add(part(unitCyl,.355,.28,.355,0xc7511d,0,.32+i*.5,0,.7))
  g.add(part(unitCyl,.42,.12,.42,0x3a3f45,0,.06,0,.6,.4))
  const steam = []
  for (let i=0;i<7;i++) {
    const m = new T.SpriteMaterial({map:glowTexture(),color:0xe8ecef,
      transparent:true,opacity:0,depthWrite:false})
    const s = new T.Sprite(m)
    s.userData.phase = i/7
    g.add(s); steam.push(s)
  }
  g.add(contactShadow(1.4,1.4,.26))
  return {group:g,steam}
}

export function createStreetProps(ctx,{settings,makePerson,place}) {
  const pools = {busStops:[],parked:[],coneClusters:[],lamps:[],
    pigeonFlocks:[],crosswalks:[],carts:[],newsstands:[],scaffolds:[],
    steamVents:[],dumpsters:[],hydrants:[],trashcans:[]}
  loadNycProps()
  const birds = []
  let elapsed = 0, placeBudget = 0
  const night = () => clamp(ctx.u?.night?.value ?? .55,0,1)

  let ensureBudget = Infinity
  function addItem(kind,group,extra={}) {
    ensureBudget--
    group.visible = false
    // Static props frustum-cull normally (people/pigeons do not: their
    // parts move around the group origin).
    group.traverse(o => { if (o.isMesh) o.frustumCulled = true })
    // Local transforms are built once; placement moves the root only.
    ctx.freezeStatic?.(group)
    ctx.scene.add(group)
    const item = {kind,group,placed:false,retry:rand(0,1.5),...extra}
    pools[kind].push(item)
    return item
  }
  // Lazy sourced props: a failed/partial chunk must fall back to no
  // prop, never crash pool creation or spin the ensure loop.
  function addNyc(kind,name) {
    const g = makeNycProp(name)
    if (!g) { ensureBudget = 0; return null }
    return addItem(kind,g)
  }
  function ensure(counts) {
    // Ramp pool creation over the first second instead of building
    // every prop (and bus-stop waiter) in the first frame.
    ensureBudget = 3
    while (ensureBudget > 0 && pools.busStops.length < counts.busStops) {
      const item = addItem('busStops',makeBusStop(),{waiters:[]})
      const n = 1+Math.floor(Math.random()*3)
      for (let i=0;i<n;i++) {
        const made = makePerson(!ctx.low)
        made.group.visible = false
        ctx.scene.add(made.group)
        item.waiters.push({...made,sitting:i === 0 && Math.random() < .5,
          phase:rand(0,9),usesPhone:Math.random() < .45,look:rand(0,6),
          slotX:-1.3+i*1.25})
      }
    }
    while (ensureBudget > 0 && pools.parked.length < counts.parked)
      addItem('parked',makeParkedCar().group,{})
    if (nycGeos?.lodCompact)
      pools.parked.slice(0,4).forEach(item=>{
        if (item.lodSwapped) return
        item.lodSwapped = true
        const lod = makeNycProp('lodCompact')
        lod.scale.set(1.15,1,1.35)
        item.group.clear(); item.group.add(lod); ctx.freezeStatic?.(item.group)
      })
    while (ensureBudget > 0 && pools.coneClusters.length < counts.coneClusters)
      addItem('coneClusters',makeConeCluster(3+Math.floor(Math.random()*3)))
    while (ensureBudget > 0 && pools.lamps.length < counts.lamps) {
      const lamp = makeStreetlight()
      addItem('lamps',lamp.group,{lamp})
    }
    while (ensureBudget > 0 && pools.pigeonFlocks.length < counts.pigeonFlocks) {
      const flock = {birds:[],centre:null,scatter:0}
      const n = ctx.low ? 5 : 8
      for (let i=0;i<n;i++) {
        const p = makePigeon()
        p.group.visible = false
        ctx.scene.add(p.group)
        flock.birds.push({...p,home:{x:rand(-2.4,2.4),z:rand(-2.4,2.4)},
          phase:rand(0,9),yaw:rand(0,6.28),fly:0,orbit:rand(6,15),
          height:rand(5,11),speed:rand(.7,1.15)})
      }
      pools.pigeonFlocks.push({kind:'pigeonFlocks',flock,placed:false,
        retry:rand(0,2),group:{visible:false,position:new T.Vector3()}})
    }
    while (ensureBudget > 0 && pools.crosswalks.length < counts.crosswalks)
      addItem('crosswalks',makeCrosswalk())
    // Sourced NYC props fill in once their lazy chunk lands.
    if (nycGeos) {
      while (ensureBudget > 0 && pools.carts.length < counts.carts)
        addNyc('carts','cart')
      while (ensureBudget > 0 && pools.newsstands.length < counts.newsstands)
        addNyc('newsstands','newsstand')
      while (ensureBudget > 0 && pools.dumpsters.length < (counts.dumpsters??0))
        addNyc('dumpsters','lodDumpster')
      while (ensureBudget > 0 && pools.hydrants.length < (counts.hydrants??0))
        addNyc('hydrants','lodHydrant')
      while (ensureBudget > 0 && pools.trashcans.length < (counts.trashcans??0))
        addNyc('trashcans','lodTrash')
      while (ensureBudget > 0 && pools.scaffolds.length < counts.scaffolds) {
        // Chain three 4 m sections into a sidewalk shed run.
        const g = new T.Group()
        for (let i=-1;i<=1;i++) {
          const s = makeNycProp('scaffold')
          if (!s) break
          s.position.x = i*4
          g.add(s)
        }
        addItem('scaffolds',g)
      }
    }
    while (ensureBudget > 0 && pools.steamVents.length < counts.steamVents) {
      const vent = makeSteamVent()
      addItem('steamVents',vent.group,{steam:vent.steam})
    }
    while (ensureBudget > 0 && birds.length < counts.birds) { ensureBudget--
      const p = makePigeon()
      p.group.scale.setScalar(1.7); p.group.visible = false
      ctx.scene.add(p.group)
      birds.push({...p,angle:rand(0,6.28),radius:rand(45,130),
        height:rand(28,60),speed:rand(.05,.11)*(Math.random()<.5?-1:1),
        phase:rand(0,9),centre:null})
    }
  }

  // Parked-car colliders for the movers list (static, tag 'parked-car'
  // so native traffic reactions and car-damage never touch them; the
  // player can still land/stand on the roof).
  function shapes() {
    const out = []
    pools.parked.forEach((item,i) => {
      if (!item.placed || !item.group.visible) return
      const p = item.group.position
      out.push({id:810000+i,x:p.x,y:p.y+.62,z:p.z,w:1.85,h:1.24,d:4.4,
        yaw:item.group.rotation.y,vx:0,vz:0,tag:'parked-car',
        roof:true,grip:false})
    })
    // NYC props are solid and landable (cart roof, newsstand roof,
    // scaffold deck you can run along).
    const solid = {carts:[1.9,2.33,2.03],newsstands:[2.5,2.3,1.65],
      scaffolds:[12,3,2],steamVents:[.7,1.5,.7],
      dumpsters:[1.45,1.48,2.13],hydrants:[.48,1.1,.48],
      trashcans:[.86,.96,.86]}
    let n = 0
    for (const [kind,[w,h,d]] of Object.entries(solid))
      for (const item of pools[kind]) {
        if (!item.placed || !item.group.visible) continue
        const p = item.group.position
        out.push({id:820000+n++,x:p.x,y:p.y+h/2,z:p.z,w,h,d,
          yaw:item.group.rotation.y,vx:0,vz:0,tag:'nyc-prop',
          roof:true,grip:kind === 'scaffolds'})
      }
    return out
  }

  function addCrosswalk(x,y,z,yaw,length) {
    // One zebra a crossing: repeated calls for the same junction
    // stacked stripes on stripes.
    if (pools.crosswalks.some(c => c.placed &&
        Math.hypot(c.group.position.x-x,c.group.position.z-z) < 12)) return
    const item = pools.crosswalks.find(c => !c.placed) ||
      pools.crosswalks[0]
    if (!item) return
    item.group.position.set(x,y,z)
    item.group.rotation.y = yaw
    item.group.scale.z = clamp(length/12,.5,1.8)
    item.group.visible = true
    item.placed = true
    item.age = 0
  }

  function tryPlace(item,player) {
    if (placeBudget <= 0) return
    placeBudget--
    const kind = {busStops:'busstop',parked:'parked',
      coneClusters:'cones',lamps:'lamp',pigeonFlocks:'pigeons',
      carts:'cart',newsstands:'newsstand',scaffolds:'scaffold',
      steamVents:'steam',dumpsters:'dumpster',hydrants:'hydrant',
      trashcans:'trashcan'}[item.kind]
    const spot = place(kind,player)
    if (!spot) { item.retry = rand(.8,2.2); return }
    // Props keep their distance from their own kind: placement only
    // validates the pavement, so without this pools cluster on the
    // nearest kerbs (lamps doubled the native rows this way).
    const minDist = {lamps:30,carts:55,newsstands:70,scaffolds:60,
      steamVents:45,dumpsters:70,hydrants:55,trashcans:45}[item.kind]
    if (minDist && pools[item.kind].some(o => o !== item && o.placed &&
        Math.hypot(o.group.position.x-spot.x,o.group.position.z-spot.z) < minDist)) {
      item.retry = rand(.8,2.2); return
    }
    item.placed = true
    item.spot = spot
    if (item.kind === 'pigeonFlocks') {
      item.flock.centre = spot
      item.group.position.set(spot.x,spot.y,spot.z)
      for (const b of item.flock.birds) b.fly = 0
    } else {
      item.group.position.set(spot.x,spot.y,spot.z)
      item.group.rotation.y = spot.yaw
      item.group.visible = true
    }
  }

  function stepWaiters(item,dt,player,action,heli) {
    const spot = item.spot
    const cos = Math.cos(spot.yaw), sin = Math.sin(spot.yaw)
    for (const w of item.waiters) {
      w.group.visible = true
      const localZ = w.sitting ? -.3 : .15
      w.group.position.set(
        spot.x+w.slotX*cos+localZ*sin,
        spot.y+(w.sitting?.34:0),
        spot.z-w.slotX*sin+localZ*cos)
      w.group.rotation.y = spot.yaw+Math.sin(elapsed*.24+w.phase)*.14
      w.group.rotation.z = 0 // poseFigure owns weight shift/breathing
      // Group scale (height/build) is set by makeFigure; overriding
      // it here flattened every waiter's build to the same body.
      const dist = Math.hypot(w.group.position.x-player.x,
        w.group.position.z-player.z)
      const showDetail = dist < 42
      if (showDetail !== w.detailShown) {
        w.detailShown = showDetail
        // Swap the skinned body geometry too, not just accessories:
        // waiters otherwise stayed at full detail forever.
        w.setDetail?.(showDetail)
        for (const m of w.detailParts || []) m.visible = showDetail
      }
      const watching = dist < 20
      // A hard landing beside the stop startles the queue; the
      // helicopter draws eyes up. Otherwise idle life: phone,
      // looking down the road for the bus, head turns.
      const landed = action?.mode === 'land' && action.age < .3 &&
        action.impact > 6
      if (landed && dist < 14) w.react = .8
      w.react = Math.max(0,(w.react || 0)-dt)
      const heliNear = heli?.present && Math.hypot(
        w.group.position.x-heli.position.x,
        w.group.position.z-heli.position.z) < 90
      const onPhone = w.usesPhone && !watching && w.react <= 0 && !heliNear
      // Full figure pose (breathing, sit/phone/idle) instead of the
      // old hand-set arm/leg angles that left torsos frozen. Far
      // waiters keep their last pose: nobody reads breathing at 60 m.
      if (dist < 55 || w.react > 0)
        poseFigure(w,w.react > 0 ? 'flinch'
          : w.sitting ? 'sit' : onPhone ? 'phone' : 'idle',
          elapsed*.9+w.phase,1)
      w.look -= dt
      if (w.look <= 0) w.look = rand(2.5,6)
      const headYaw = watching || heliNear
        ? clamp(Math.atan2((heliNear ? heli.position.x : player.x)-
            w.group.position.x,(heliNear ? heli.position.z : player.z)-
            w.group.position.z)-spot.yaw,-1,1)
        : Math.sin(elapsed*.35+w.phase)*.55
      w.head.rotation.y += clamp(headYaw-w.head.rotation.y,-3*dt,3*dt)
      if (!onPhone) w.head.rotation.x = heliNear ? -.55
        : watching ? -.08 : w.head.rotation.x
      if (w.phone) {
        w.phone.visible = !!onPhone
        w.phone.position.set(w.sitting ? 0 : .07,
          w.sitting ? .82 : 1.21,.3)
        w.phone.rotation.x = .5
      }
    }
  }

  function stepFlock(item,dt,player,action,heli) {
    const flock = item.flock, c = flock.centre
    if (!c) return
    const dist = Math.hypot(c.x-player.x,c.z-player.z)
    const landed = action?.mode === 'land' && action.age < .3 &&
      action.impact > 6
    const heliDist = heli?.present
      ? Math.hypot(c.x-heli.position.x,c.z-heli.position.z) : Infinity
    const react = birdReaction({dist,
      threatHeight:player.y-c.y,landed})
    if (react === 'scatter' || heliDist < 40) flock.scatter = 6
    flock.scatter = Math.max(0,flock.scatter-dt)
    for (const b of flock.birds) {
      b.group.visible = true
      if (flock.scatter > 0) b.fly = Math.min(1,b.fly+dt*.9)
      else b.fly = Math.max(0,b.fly-dt*.35)
      if (b.fly > .02) {
        // Burst up, circle the spot, then drop back as fly eases out.
        const a = elapsed*b.speed*1.6+b.phase
        const r = b.orbit*b.fly
        b.group.position.set(c.x+Math.cos(a)*r+b.home.x*(1-b.fly),
          c.y+.1+Math.sin(b.fly*Math.PI*.62)*b.height,
          c.z+Math.sin(a)*r+b.home.z*(1-b.fly))
        b.group.rotation.y = -a+(b.speed > 0 ? 0 : Math.PI)
        const flap = Math.sin(elapsed*17+b.phase)*.95
        b.wings[0].rotation.z = flap; b.wings[1].rotation.z = -flap
        b.head.rotation.x = 0
      } else {
        // Peck, strut a few steps, head-bob; hop away if crowded.
        const hop = react === 'hop'
          ? Math.abs(Math.sin(elapsed*6+b.phase))*.22 : 0
        const wander = Math.sin(elapsed*.22+b.phase)*.8
        b.yaw += Math.sin(elapsed*.5+b.phase*2)*dt*.7
        b.group.position.set(c.x+b.home.x+Math.sin(b.yaw)*wander,
          c.y+.02+hop,c.z+b.home.z+Math.cos(b.yaw)*wander)
        b.group.rotation.y = b.yaw
        b.wings[0].rotation.z = b.wings[1].rotation.z = .08
        b.head.rotation.x = Math.max(0,Math.sin(elapsed*2.6+b.phase*3))*.85
      }
    }
  }

  function step(dt,player,action={},heli=null) {
    elapsed += dt
    placeBudget = 2
    const counts = propCounts(settings,ctx.low)
    ensure(counts)
    const glow = .18+night()*1.5
    for (const [kind,items] of Object.entries(pools)) {
      const target = counts[kind] ?? items.length
      items.forEach((item,i) => {
        const active = i < target
        if (!active) {
          item.group.visible = false
          item.waiters?.forEach(w => w.group.visible = false)
          item.flock?.birds.forEach(b => b.group.visible = false)
          return
        }
        if (kind === 'crosswalks') {
          if (item.placed) {
            item.age = (item.age||0)+dt
            const d = Math.hypot(item.group.position.x-player.x,
              item.group.position.z-player.z)
            if (d > 300 || item.age > 240) {
              item.placed = false; item.group.visible = false
            }
          }
          return
        }
        if (!item.placed) {
          item.retry -= dt
          if (item.retry <= 0) tryPlace(item,player)
          return
        }
        const p = item.group.position
        const dist = Math.hypot(p.x-player.x,p.z-player.z)
        if (dist > 300) { // recycle near wherever the player went
          item.placed = false; item.group.visible = false
          item.waiters?.forEach(w => w.group.visible = false)
          item.flock?.birds.forEach(b => b.group.visible = false)
          item.retry = rand(0,.8)
          return
        }
        if (kind === 'steamVents' && item.steam) {
          for (const s of item.steam) {
            const t = (elapsed*.14+s.userData.phase)%1
            s.position.set(Math.sin((elapsed+t*9)*1.3)*t*.8,
              1.5+t*5.5,Math.cos(elapsed*.9+t*7)*t*.5)
            const sc = .8+t*3.2
            s.scale.set(sc,sc,1)
            s.material.opacity = Math.sin(t*Math.PI)*.34
          }
        }
        else if (kind === 'busStops') stepWaiters(item,dt,player,action,heli)
        else if (kind === 'pigeonFlocks') stepFlock(item,dt,player,action,heli)
        else if (kind === 'lamps') {
          const lamp = item.lamp
          const flick = lamp.flicker &&
            Math.sin(elapsed*31+lamp.phase) > .86 ? .15 : 1
          lamp.headMat.emissiveIntensity = glow*flick
          // Halo + pavement pool follow the night factor; both are
          // additive transparents, invisible (and cheap) by day.
          const nightGlow = Math.max(0,night()-.12)*flick
          if (lamp.glowMat) lamp.glowMat.opacity = nightGlow*.5
          if (lamp.poolMat) lamp.poolMat.opacity = nightGlow*.17
        }
      })
    }
    // Sky birds circle a centre that follows the player loosely, so
    // there is usually something moving overhead; they veer off when
    // the helicopter is near.
    birds.forEach((b,i) => {
      if (i >= counts.birds) { b.group.visible = false; return }
      b.centre ??= {x:player.x,z:player.z}
      b.centre.x += clamp(player.x-b.centre.x,-dt*6,dt*6)
      b.centre.z += clamp(player.z-b.centre.z,-dt*6,dt*6)
      let cx = b.centre.x, cz = b.centre.z
      if (heli?.present) {
        const d = Math.hypot(cx-heli.position.x,cz-heli.position.z)
        if (d < 160) {
          cx += (cx-heli.position.x)/(d||1)*90
          cz += (cz-heli.position.z)/(d||1)*90
        }
      }
      b.angle += dt*b.speed*(heli?.present ? 1.8 : 1)
      b.group.visible = true
      b.group.position.set(cx+Math.cos(b.angle)*b.radius,
        player.y+b.height+Math.sin(elapsed*.7+b.phase)*3,
        cz+Math.sin(b.angle)*b.radius)
      b.group.rotation.y = -b.angle+(b.speed > 0 ? Math.PI : 0)
      const flap = Math.sin(elapsed*9+b.phase)*.8
      b.wings[0].rotation.z = flap; b.wings[1].rotation.z = -flap
    })
  }
  return {step,shapes,addCrosswalk,pools,birds}
}

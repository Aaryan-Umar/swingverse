import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {makeFigure, poseFigure} from './npc-figure.js'

// Six explorable rooftop buildings (apartment, office, cafe, penthouse,
// library, gym) on large flat roofs near the summit, each with a
// furnished interior, two animated residents, a dressed facade
// (brick, framed/mullioned windows, cornice, awning, signage, roof
// deck with planters/AC/string lights) and an enterable street-level
// storefront pavilion at its base housing the lift. Enter through the
// door, a breakable window, or the roof hatch (stairs inside); jump in
// the lift cab / storefront to ride between roof and street.
// Walls/floors/furniture are dynamic colliders via ctx.movers.
//
// Perf: shared unit geometries + cached materials + procedural canvas
// textures (no downloads); whole buildings cull past 300 m, small
// detail past 95 m, resident face/accessory detail past 55 m, and the
// interior point light only burns within 75 m. Beacon + sign stay
// visible from afar so the buildings remain findable.
export const INTERIOR_TYPES = ['Apartment', 'Office', 'Cafe', 'Penthouse', 'Library', 'Gym']
export const INTERIOR_LOD = {building: 300, detail: 95, street: 230, streetDetail: 85,
  npcDetail: 55, light: 75, npcUpdate: 140}
export function chooseRoofs(shapes, summit, count = 4, spacing = 170) {
  const candidates = shapes.filter(s => !s.dynamic && s.tag === 'building' && s.roof &&
    s.w >= 24 && s.d >= 20 && s.maxY >= 22 && s.maxY <= 130)
    .sort((a, b) => Math.hypot(a.x - summit[0], a.z - summit[2]) -
      Math.hypot(b.x - summit[0], b.z - summit[2]))
  const chosen = []
  for (const s of candidates) {
    if (chosen.some(c => Math.hypot(c.x - s.x, c.z - s.z) < spacing)) continue
    chosen.push(s)
    if (chosen.length >= count) break
  }
  return chosen
}
export const glassBreaks = speed => speed > 9

// ---- shared geometry / materials / procedural textures -------------
const GEO = {
  box: new T.BoxGeometry(1, 1, 1),
  cyl: new T.CylinderGeometry(.5, .5, 1, 16),
  sphere: new T.SphereGeometry(.5, 16, 12),
  cone: new T.CylinderGeometry(.18, .5, 1, 16),
  plane: new T.PlaneGeometry(1, 1)
}
const texCache = new Map()
function canvasTex(key, w, h, draw, rx = 1, ry = 1) {
  if (typeof document === 'undefined') return null
  if (!texCache.has(key)) {
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    draw(canvas.getContext('2d'), w, h)
    const tex = new T.CanvasTexture(canvas)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.repeat.set(rx, ry)
    tex.anisotropy = 4
    tex.colorSpace = T.SRGBColorSpace
    texCache.set(key, tex)
  }
  return texCache.get(key)
}
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16)
  const c = v => Math.max(0, Math.min(255, Math.round(v * f)))
  return `rgb(${c(n >> 16 & 255)},${c(n >> 8 & 255)},${c(n & 255)})`
}
const brickTex = (base, rx, ry) => canvasTex(`brick${base}/${rx}/${ry}`, 512, 512, (g, w, h) => {
  g.fillStyle = '#8d8378'; g.fillRect(0, 0, w, h)
  const bh = 32, bw = 104
  for (let row = 0; row < h / bh; row++) for (let col = -1; col < w / bw + 1; col++) {
    const x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh
    g.fillStyle = shade(base, .82 + Math.random() * .36)
    g.fillRect(x + 3, y + 3, bw - 6, bh - 6)
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x + 3, y + 3, bw - 6, 5)
    g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(x + 3, y + bh - 9, bw - 6, 6)
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,240,220'},${Math.random() * .14})`
      g.fillRect(x + 4 + Math.random() * (bw - 8), y + 4 + Math.random() * (bh - 8), 3, 2)
    }
  }
}, rx, ry)
const woodTex = (rx, ry) => canvasTex(`wood/${rx}/${ry}`, 512, 512, (g, w, h) => {
  const tones = ['#8a6242', '#7d583a', '#966e4a', '#845c3e']
  for (let p = 0; p < 8; p++) {
    g.fillStyle = tones[p % 4]; g.fillRect(0, p * 64, w, 64)
    for (let i = 0; i < 22; i++) {
      g.strokeStyle = `rgba(60,36,18,${.08 + Math.random() * .16})`
      g.lineWidth = 1 + Math.random() * 2
      g.beginPath()
      const y = p * 64 + Math.random() * 64
      g.moveTo(0, y); g.bezierCurveTo(w * .3, y + 4, w * .7, y - 4, w, y); g.stroke()
    }
    g.fillStyle = 'rgba(40,24,12,.55)'; g.fillRect(0, p * 64, w, 3)
    g.fillRect((p * 197) % w, p * 64, 3, 64)
  }
}, rx, ry)
const plasterTex = tint => canvasTex(`plaster${tint}`, 256, 256, (g, w, h) => {
  g.fillStyle = tint; g.fillRect(0, 0, w, h)
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${Math.random() < .5 ? '90,70,50' : '255,252,240'},${Math.random() * .07})`
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2)
  }
  g.fillStyle = 'rgba(120,95,70,.10)'
  for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 2, h)
}, 4, 1)
const rugTex = (a, b) => canvasTex(`rug${a}${b}`, 256, 256, (g, w, h) => {
  g.fillStyle = a; g.fillRect(0, 0, w, h)
  g.strokeStyle = b; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28)
  g.lineWidth = 3; g.strokeRect(34, 34, w - 68, h - 68)
  g.fillStyle = b
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const cx = 32 + x * 28, cy = 32 + y * 28
    g.beginPath(); g.moveTo(cx, cy - 8); g.lineTo(cx + 8, cy)
    g.lineTo(cx, cy + 8); g.lineTo(cx - 8, cy); g.fill()
  }
})
const booksTex = () => canvasTex('books', 512, 256, (g, w, h) => {
  g.fillStyle = '#3a2a1e'; g.fillRect(0, 0, w, h)
  const cols = ['#9c3d38', '#335270', '#347b79', '#c08a3e', '#5b4a68', '#7a2e35',
    '#435968', '#d8d2c4', '#2f5d5a', '#b56847', '#1f2937', '#8a5a72']
  for (let shelf = 0; shelf < 3; shelf++) {
    const y0 = shelf * 86
    let x = 8
    while (x < w - 16) {
      const bw = 12 + Math.random() * 20, bh = 58 + Math.random() * 18
      g.fillStyle = cols[Math.floor(Math.random() * cols.length)]
      g.fillRect(x, y0 + 80 - bh, bw, bh)
      g.fillStyle = 'rgba(255,240,200,.5)'; g.fillRect(x + 2, y0 + 84 - bh, bw - 4, 3)
      x += bw + 2
    }
    g.fillStyle = '#54382a'; g.fillRect(0, y0 + 80, w, 7)
  }
})
const artTex = i => canvasTex(`art${i}`, 256, 192, (g, w, h) => {
  const hues = [['#e01b2f', '#f59e0b', '#2563eb'], ['#0ea5e9', '#14532d', '#facc15'],
    ['#7c3aed', '#db2777', '#0f766e'], ['#ea580c', '#78350f', '#335270']][i % 4]
  const grad = g.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, hues[0]); grad.addColorStop(1, hues[1])
  g.fillStyle = grad; g.fillRect(0, 0, w, h)
  g.fillStyle = hues[2]
  g.beginPath(); g.arc(w * (.3 + .12 * i), h * .42, 44, 0, 7); g.fill()
  g.fillStyle = 'rgba(255,255,255,.75)'
  for (let k = 0; k < 4; k++) g.fillRect(24, h - 34 - k * 16, 90 + k * 34, 7)
})
const menuTex = () => canvasTex('menu', 512, 256, (g, w, h) => {
  g.fillStyle = '#1c1c22'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#f5e9d0'; g.font = '800 44px system-ui,sans-serif'
  g.textAlign = 'center'; g.fillText('MENU', w / 2, 56)
  g.font = '600 27px system-ui,sans-serif'; g.textAlign = 'left'
  ;['espresso', 'flat white', 'matcha', 'croissant', 'soup of the day'].forEach((s, i) => {
    g.fillText(s, 48, 108 + i * 30)
    g.textAlign = 'right'; g.fillText(`${3 + i}.50`, w - 48, 108 + i * 30); g.textAlign = 'left'
  })
})
const marbleTex = () => canvasTex('marble', 256, 256, (g, w, h) => {
  g.fillStyle = '#e9e6df'; g.fillRect(0, 0, w, h)
  for (let i = 0; i < 16; i++) {
    g.strokeStyle = `rgba(120,125,135,${.16 + Math.random() * .3})`
    g.lineWidth = .8 + Math.random() * 2
    g.beginPath(); let x = Math.random() * w, y = 0; g.moveTo(x, y)
    while (y < h) { x += (Math.random() - .5) * 42; y += 26; g.lineTo(x, y) }
    g.stroke()
  }
}, 2, 1)
const tileTex = () => canvasTex('tile', 256, 256, (g, w, h) => {
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    g.fillStyle = (x + y) % 2 ? '#cfd6d2' : '#eef1ee'
    g.fillRect(x * 64, y * 64, 64, 64)
  }
  g.strokeStyle = '#9aa5a0'; g.lineWidth = 3
  for (let i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke()
    g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke()
  }
}, 5, 4)
const signTex = (text, bg, fg) => canvasTex(`sign${text}${bg}`, 512, 112, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h)
  g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16)
  g.fillStyle = fg; g.font = '800 52px system-ui,sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text.toUpperCase(), w / 2, h / 2 + 2, w - 44)
})

const matCache = new Map()
function material(color, {rough = .68, metal = .06, map = null, emissive = 0,
  opacity = 1, side = T.FrontSide} = {}) {
  const key = `${color}/${rough}/${metal}/${map?.uuid ?? ''}/${emissive}/${opacity}/${side}`
  if (!matCache.has(key)) {
    const m = new T.MeshStandardMaterial({color, roughness: rough, metalness: metal,
      emissive, emissiveIntensity: emissive ? .85 : 0,
      transparent: opacity < 1, opacity, side})
    if (map) m.map = map
    matCache.set(key, m)
  }
  return matCache.get(key)
}
function mesh(geo, w, h, d, mat, x, y, z, opts = {}) {
  const m = new T.Mesh(geo, mat)
  m.scale.set(w, h, d)
  m.position.set(x, y, z)
  if (opts.rx) m.rotation.x = opts.rx
  if (opts.ry) m.rotation.y = opts.ry
  if (opts.rz) m.rotation.z = opts.rz
  m.frustumCulled = false // whole-building distance culling instead
  return m
}
function label(text, color) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 128
  const g = canvas.getContext('2d')
  g.fillStyle = 'rgba(8,10,16,.72)'; g.beginPath(); g.roundRect(56, 18, 400, 92, 24); g.fill()
  g.fillStyle = color; g.font = '800 52px system-ui,sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text.toUpperCase(), 256, 66)
  const sprite = new T.Sprite(new T.SpriteMaterial({
    map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false}))
  sprite.scale.set(22, 5.5, 1)
  return sprite
}

// Bake a group's static meshes into one mesh per material (hundreds of
// furniture/trim boxes -> a few dozen draw calls). Excluded subtrees
// (residents, breakable panes, the detail subgroup) stay dynamic.
function mergeStatic(root, exclude = new Set()) {
  root.updateMatrixWorld(true)
  const byMaterial = new Map(), remove = []
  const walk = obj => {
    if (exclude.has(obj)) return
    if (obj.isMesh) {
      const geo = obj.geometry.clone().applyMatrix4(obj.matrixWorld)
      if (!byMaterial.has(obj.material)) byMaterial.set(obj.material, [])
      byMaterial.get(obj.material).push(geo)
      remove.push(obj)
      return
    }
    for (const child of [...obj.children]) walk(child)
  }
  for (const child of [...root.children]) walk(child)
  for (const m of remove) m.parent?.remove(m)
  for (const [mat, geos] of byMaterial) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)
    if (!merged) continue
    const m = new T.Mesh(merged, mat)
    m.frustumCulled = false
    root.add(m)
  }
}

export function createInteriors(ctx, {motor, respawn}) {
  const summit = ctx.summit?.position ?? [0, 420, 0]
  const nearby = []
  const found = motor.geo.query(summit[0] - 650, summit[2] - 650,
    summit[0] + 650, summit[2] + 650, nearby)
  let roofs = chooseRoofs(found, summit, INTERIOR_TYPES.length, 170)
  if (roofs.length < INTERIOR_TYPES.length)
    roofs = chooseRoofs(found, summit, INTERIOR_TYPES.length, 115)
  const buildings = []
  let nextId = 920000
  const accents = [0xe01b2f, 0x2563eb, 0xf59e0b, 0x7c3aed, 0x0f766e, 0xdb2777]
  const accentCss = ['#ff5a6e', '#6ea8ff', '#ffb84d', '#c4a1ff', '#2dd4bf', '#f472b6']
  const brickBases = ['#8a4a3a', '#7d5a48', '#93503c', '#6e4a52', '#7a6248', '#84504a']
  const plasterTints = ['#e6ddcb', '#dfe6ea', '#f0e2cc', '#e2d8ea', '#e8e0cc', '#dde8e2']

  roofs.forEach((roof, index) => {
    const type = INTERIOR_TYPES[index % INTERIOR_TYPES.length]
    const W = Math.min(19, roof.w - 5), D = Math.min(15, roof.d - 5), H = 4.4
    const cx = roof.x, cz = roof.z, floorY = roof.maxY + .08
    const baseY = floorY + .16
    const group = new T.Group()          // rooftop building (culled)
    const detail = new T.Group()         // small props (culled sooner)
    const far = new T.Group()            // beacon + sign (always)
    const streetGroup = new T.Group()    // storefront pavilion
    const streetDetail = new T.Group()
    group.add(detail); streetGroup.add(streetDetail)
    const colliders = [], panes = []
    const solid = (x, y, z, w, h, d, tag = 'building') => {
      colliders.push({id: nextId++, x, y, z, w, h, d, yaw: 0,
        vx: 0, vy: 0, vz: 0, tag, grip: true, roof: true})
    }
    // box(parent,w,h,d,colourOrMaterial,x,y,z,opts) — opts.collide adds
    // an axis-aligned collider of the same size (or opts.collide=[w,h,d]).
    const box = (parent, w, h, d, colour, x, y, z, opts = {}) => {
      const mat = colour?.isMaterial ? colour : material(colour, opts)
      const m = mesh(opts.geo ?? GEO.box, w, h, d, mat, x, y, z, opts)
      parent.add(m)
      if (opts.collide) {
        const [cw, ch, cd] = Array.isArray(opts.collide) ? opts.collide : [w, h, d]
        solid(x, y, z, cw, ch, cd, opts.tag)
      }
      return m
    }
    const B = (w, h, d, c, x, y, z, o) => box(group, w, h, d, c, x, y, z, o)
    const Dt = (w, h, d, c, x, y, z, o) => box(detail, w, h, d, c, x, y, z, o)
    const brick = material(0xffffff, {map: brickTex(brickBases[index], 7, 2), rough: .9})
    const brickSide = material(0xffffff, {map: brickTex(brickBases[index], 5, 2), rough: .9})
    const trim = accents[index]
    const trimMat = material(trim, {rough: .5})
    const stone = material(0x9a958c, {rough: .95})
    const darkMetal = material(0x2b2f36, {rough: .45, metal: .55})
    const roofMat = material(0x777c82, {map: plasterTex('#6a6e73'), rough: .96})
    const glassMat = material(0xa8d4e6, {rough: .08, metal: .25, opacity: .34,
      emissive: 0x1a2a33, side: T.DoubleSide})

    // ---- shell: deck, floor, roof + hatch, walls with openings ----
    B(W + 7, .14, D + 7, material(0xffffff, {map: woodTex(6, 5), rough: .9}),
      cx, floorY - .05, cz, {collide: [W + 7, .14, D + 7], tag: 'building'})
    B(W, .25, D, 0x6b4a35, cx, floorY, cz, {collide: true})
    B(W - .5, .07, D - .5, material(0xffffff, {map: woodTex(5, 4), rough: .62}),
      cx, floorY + .15, cz)
    const hatchW = 4.6
    B(W - hatchW, .28, D, roofMat, cx - hatchW / 2, floorY + H, cz, {collide: true})
    B(hatchW, .28, D - 4.6, roofMat, cx + W / 2 - hatchW / 2, floorY + H, cz - 2.3,
      {collide: true})
    // Hatch rim + open hatch door leaning by the gap.
    Dt(hatchW, .18, .22, darkMetal, cx + W / 2 - hatchW / 2, floorY + H + .18, cz + D / 2 - 4.6)
    Dt(.22, .18, 4.6, darkMetal, cx + W / 2 - hatchW, floorY + H + .18, cz + D / 2 - 2.3)
    Dt(3.4, .1, 4.2, darkMetal, cx + W / 2 - hatchW - 1.2, floorY + H + .5, cz + D / 2 - 2.3,
      {rz: .5})
    const wy = floorY + H / 2
    // South wall with door gap; other walls with window gaps.
    B(W / 2 - 1.2, H, .35, brick, cx - W / 4 - .6, wy, cz + D / 2, {collide: true})
    B(W / 2 - 1.2, H, .35, brick, cx + W / 4 + .6, wy, cz + D / 2, {collide: true})
    B(2.4, H - 3.1, .35, brick, cx, floorY + 3.1 + (H - 3.1) / 2, cz + D / 2, {collide: true})
    B(W, 1.0, .35, brick, cx, floorY + .5, cz - D / 2, {collide: true})
    B(W, H - 2.9, .35, brick, cx, floorY + 2.9 + (H - 2.9) / 2, cz - D / 2, {collide: true})
    for (const side of [-1, 1]) {
      B(.35, 1.0, D, brickSide, cx + side * W / 2, floorY + .5, cz, {collide: true})
      B(.35, H - 2.9, D, brickSide, cx + side * W / 2, floorY + 2.9 + (H - 2.9) / 2, cz,
        {collide: true})
      B(.35, 1.9, 2.2, brickSide, cx + side * W / 2, floorY + 1.95, cz - D / 2 + 1.1,
        {collide: true})
      B(.35, 1.9, 2.2, brickSide, cx + side * W / 2, floorY + 1.95, cz + D / 2 - 1.1,
        {collide: true})
    }
    // Stone base, accent band, cornice, parapet cap — perimeter
    // strips only, never solid slabs across the interior.
    const perim = (over, h, mat, y) => {
      B(W + over * 2, h, over + .35, mat, cx, y, cz - D / 2 - over / 2 + .17)
      B(W + over * 2, h, over + .35, mat, cx, y, cz + D / 2 + over / 2 - .17)
      B(over + .35, h, D + over * 2, mat, cx - W / 2 - over / 2 + .17, y, cz)
      B(over + .35, h, D + over * 2, mat, cx + W / 2 + over / 2 - .17, y, cz)
    }
    perim(.22, .75, stone, floorY + .32)
    perim(.17, .42, trimMat, floorY + H - .55)
    perim(.38, .26, stone, floorY + H - .18)
    perim(.28, .18, darkMetal, floorY + H + .08)
    // Interior lining: plaster accent wall (north), skirting, beams.
    Dt(W - .6, H - .4, .06, material(0xffffff, {map: plasterTex(plasterTints[index]), rough: .94}),
      cx, floorY + H / 2, cz - D / 2 + .22)
    for (let i = 0; i < 4; i++)
      Dt(.28, .3, D - .6, 0x4a3626, cx - W / 2 + 2.4 + i * (W - 4.8) / 3, floorY + H - .32, cz,
        {rough: .85})
    // Breakable glass with frames, mullions and sills.
    const pane = (x, z, w, d, alongX) => {
      const m = box(group, w, 1.9, d, glassMat, x, floorY + 1.95, z)
      const collider = {id: nextId++, x, y: floorY + 1.95, z, w, h: 1.9, d, yaw: 0,
        vx: 0, vy: 0, vz: 0, tag: 'glass', grip: false, roof: false}
      colliders.push(collider)
      panes.push({mesh: m, collider, broken: false, x, z, y: floorY + 1.95})
      const len = alongX ? w : d
      const frame = (off, horiz) => {
        if (alongX) Dt(horiz ? len + .3 : .14, horiz ? .16 : 2.05, .5, stone,
          x + off, floorY + (horiz ? (off > 0 ? 2.98 : .92) : 1.95), z)
        else Dt(.5, horiz ? .16 : 2.05, horiz ? len + .3 : .14, stone,
          x, floorY + (horiz ? (off > 0 ? 2.98 : .92) : 1.95), z + off)
      }
      frame(1, true); frame(-1, true)
      const mullions = Math.max(2, Math.round(len / 2.4))
      for (let i = 0; i <= mullions; i++) {
        const off = -len / 2 + len * i / mullions
        if (alongX) Dt(.11, 1.95, .44, darkMetal, x + off, floorY + 1.95, z)
        else Dt(.44, 1.95, .11, darkMetal, x, floorY + 1.95, z + off)
      }
      if (alongX) Dt(len + .5, .13, .62, stone, x, floorY + .88, z)
      else Dt(.62, .13, len + .5, stone, x, floorY + .88, z)
    }
    pane(cx, cz - D / 2, W - 1, .12, true)
    pane(cx - W / 2, cz, .12, D - 4.4, false)
    pane(cx + W / 2, cz, .12, D - 4.4, false)
    // Curtains + radiator inside the north window.
    for (const side of [-1, 1])
      Dt(.85, 2.5, .16, 0x8a7a68, cx + side * (W / 2 - 1.1), floorY + 1.95, cz - D / 2 + .45,
        {rough: .95})
    Dt(4.6, .75, .24, 0xd8d8d2, cx, floorY + .55, cz - D / 2 + .42, {rough: .5, metal: .3})
    // Door: frame, open glazed leaf, handle, steps, awning, sign, lanterns.
    for (const side of [-1, 1])
      Dt(.22, 3.2, .55, stone, cx + side * 1.3, floorY + 1.6, cz + D / 2)
    Dt(2.85, .26, .55, stone, cx, floorY + 3.22, cz + D / 2)
    const doorLeaf = new T.Group()
    doorLeaf.position.set(cx - 1.15, baseY, cz + D / 2)
    doorLeaf.rotation.y = -.85
    detail.add(doorLeaf)
    box(doorLeaf, 1.1, 3.0, .09, trimMat, .55, 1.5, 0)
    box(doorLeaf, .82, 1.7, .05, glassMat, .55, 1.95, .03)
    box(doorLeaf, .3, .06, .06, darkMetal, .92, 1.45, .1)
    Dt(3.4, .16, 1.15, stone, cx, floorY + .08, cz + D / 2 + .75)
    Dt(3.9, .14, 1.7, trimMat, cx, floorY + 3.38, cz + D / 2 + .8, {rx: .32, rough: .85})
    const signBoard = material(0xffffff, {
      map: signTex(type, '#14181f', accentCss[index]), rough: .6})
    Dt(4.6, .72, .16, signBoard, cx, floorY + H - .62, cz + D / 2 + .3)
    for (const side of [-1, 1]) {
      Dt(.16, .34, .16, darkMetal, cx + side * 1.75, floorY + 2.75, cz + D / 2 + .32)
      Dt(.11, .2, .11, material(0xffd9a0, {emissive: 0xffb45e, rough: .4}),
        cx + side * 1.75, floorY + 2.72, cz + D / 2 + .32)
    }
    // Beacon + floating label (far group).
    const sign = label(type, accentCss[index])
    sign.position.set(cx, floorY + H + 5.5, cz)
    far.add(sign)
    const beacon = new T.Mesh(new T.CylinderGeometry(.55, .55, 90, 12, 1, true),
      new T.MeshBasicMaterial({color: trim, transparent: true, opacity: .16,
        blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide}))
    beacon.position.set(cx, floorY + H + 45, cz)
    beacon.frustumCulled = false
    far.add(beacon)
    // Stairs up to the hatch along the east wall, with a handrail.
    for (let i = 0; i < 9; i++) {
      const y = floorY + .35 + i * (H / 9)
      B(2.2, .22, 1.05, material(0xffffff, {map: woodTex(1, 1), rough: .7}),
        cx + W / 2 - 1.6, y, cz + D / 2 - 2.2 - i * 1.02, {collide: true})
      if (i % 2 === 0) Dt(.07, 1.0, .07, darkMetal, cx + W / 2 - 2.65, y + .55,
        cz + D / 2 - 2.2 - i * 1.02)
    }
    Dt(.08, .08, 9.4, darkMetal, cx + W / 2 - 2.65, floorY + 2.9, cz + D / 2 - 6.3, {rx: .46})
    // Elevator cab, SW corner: framed, lit, floor indicator.
    const lift = {x: cx - W / 2 + 2.1, z: cz + D / 2 - 2.1}
    B(3.4, H, .3, 0x3a4048, lift.x, wy, lift.z - 1.7, {collide: true, rough: .4, metal: .5})
    B(.3, H, 3.4, 0x3a4048, lift.x - 1.7, wy, lift.z, {collide: true, rough: .4, metal: .5})
    B(3.4, .18, 3.4, 0x22262e, lift.x, floorY + H - .1, lift.z)
    Dt(2.4, .08, .5, material(0xfff2c4, {emissive: 0xccaa55}), lift.x, floorY + H - .35, lift.z)
    Dt(.5, .34, .08, material(0x101418, {emissive: trim}), lift.x + 1.85, floorY + 2.6, lift.z)
    Dt(3.0, .06, 3.0, material(0xffffff, {map: tileTex(), rough: .5}), lift.x, baseY + .03, lift.z)
    // Roof-deck dressing: planters, AC unit, vent, railing, string lights.
    const planter = (x, z) => {
      Dt(1.7, .62, .8, 0x4a4238, x, floorY + .31, z, {rough: .9})
      for (let i = 0; i < 3; i++)
        Dt(.62, .58, .62, i % 2 ? 0x2e6b3e : 0x3a7d4a, x - .5 + i * .5, floorY + .88, z,
          {geo: GEO.sphere, rough: .95})
    }
    planter(cx - W / 2 - 1.9, cz + D / 2 + 1.9)
    planter(cx + W / 2 + 1.9, cz + D / 2 + 1.9)
    planter(cx - W / 2 - 1.9, cz - D / 2 - 1.9)
    Dt(2.2, 1.15, 1.6, 0x8b939c, cx + W / 2 + 1.8, floorY + .58, cz - D / 2 - 1.6,
      {rough: .45, metal: .6})
    Dt(1.15, .1, 1.15, 0x3a4048, cx + W / 2 + 1.8, floorY + 1.2, cz - D / 2 - 1.6,
      {geo: GEO.cyl, rough: .5, metal: .5})
    Dt(.55, 1.5, .55, 0x9aa3ad, cx - W / 2 - 1.8, floorY + .75, cz - 2, {geo: GEO.cyl, metal: .5})
    for (let i = 0; i <= 10; i++)
      Dt(.07, 1.0, .07, darkMetal, cx - W / 2 - 3.2 + i * (W + 6.4) / 10, floorY + .5, cz + D / 2 + 3.2)
    Dt(W + 6.4, .07, .07, darkMetal, cx, floorY + 1.0, cz + D / 2 + 3.2)
    Dt(W + 6.4, .05, .05, darkMetal, cx, floorY + .55, cz + D / 2 + 3.2)
    const bulbMat = material(0xffe2b0, {emissive: 0xffc978, rough: .4})
    let prevBulb = null
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, x = cx - W / 2 - 2.6 + t * (W + 5.2)
      const y = floorY + 3.35 - Math.sin(t * Math.PI) * .45
      Dt(.13, .13, .13, bulbMat, x, y, cz + D / 2 + 2.2, {geo: GEO.sphere})
      if (prevBulb) {
        const dx = x - prevBulb[0], dy = y - prevBulb[1]
        Dt(Math.hypot(dx, dy), .025, .025, darkMetal,
          (x + prevBulb[0]) / 2, (y + prevBulb[1]) / 2 + .07, cz + D / 2 + 2.2,
          {rz: Math.atan2(dy, dx)})
      }
      prevBulb = [x, y]
    }

    // ---- furniture helpers (local dx,dz from centre) ----------------
    const F = (parent, w, h, d, c, dx, dy, dz, o = {}) =>
      box(parent, w, h, d, c, cx + dx, baseY + dy, cz + dz, o)
    const rug = (dx, dz, w, d, a, b) =>
      F(detail, w, .035, d, material(0xffffff, {map: rugTex(a, b), rough: .96}), dx, .02, dz)
    const chair = (dx, dz, ry = 0, colour = 0x5a4632) => {
      const g = new T.Group()
      g.position.set(cx + dx, baseY, cz + dz); g.rotation.y = ry
      detail.add(g)
      box(g, .52, .08, .5, colour, 0, .47, 0, {rough: .8})
      box(g, .52, .62, .07, colour, 0, .82, -.24, {rough: .8})
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        box(g, .06, .47, .06, 0x3a2c20, sx * .21, .23, sz * .2)
      return g
    }
    const table = (dx, dz, w = 2.2, d = 1.2, colour = 0x7a5a3d) => {
      F(group, w, .09, d, colour, dx, .74, dz, {rough: .55,
        collide: [w, .8, d], tag: 'prop'})
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        F(detail, .09, .72, .09, 0x4a3626, dx + sx * (w / 2 - .12), .36, dz + sz * (d / 2 - .12))
    }
    const sofa = (dx, dz, ry, colour) => {
      const g = new T.Group()
      g.position.set(cx + dx, baseY, cz + dz); g.rotation.y = ry
      group.add(g)
      box(g, 3.4, .55, 1.25, colour, 0, .42, 0, {rough: .92})
      box(g, 3.4, .85, .32, colour, 0, .85, -.5, {rough: .92})
      for (const sx of [-1, 1]) box(g, .38, .42, 1.25, colour, sx * 1.55, .82, 0, {rough: .92})
      for (const sx of [-1, 1])
        box(g, 1.35, .18, 1.0, material(colour, {rough: .95}), sx * .72, .76, .05)
      box(g, .55, .55, .18, trimMat, -1.05, .95, -.28, {rz: .18, rough: .95})
      box(g, .55, .55, .18, 0xe8e2d4, 1.05, .95, -.28, {rz: -.15, rough: .95})
      const swap = Math.abs(Math.sin(ry)) > .5
      solid(cx + dx, baseY + .55, cz + dz, swap ? 1.35 : 3.5, 1.1, swap ? 3.5 : 1.35, 'prop')
    }
    const shelf = (dx, dz, ry, w = 4.2) => {
      const g = new T.Group()
      g.position.set(cx + dx, baseY, cz + dz); g.rotation.y = ry
      group.add(g)
      box(g, w, 2.7, .42, 0x4a3626, 0, 1.35, 0, {rough: .8})
      box(g, w - .24, 2.45, .06, material(0xffffff, {map: booksTex(), rough: .9}), 0, 1.32, .22)
      const swap = Math.abs(Math.sin(ry)) > .5
      solid(cx + dx, baseY + 1.35, cz + dz, swap ? .55 : w, 2.7, swap ? w : .55, 'prop')
    }
    const plant = (dx, dz, s = 1) => {
      F(detail, .52 * s, .55 * s, .52 * s, 0x9a5a40, dx, .28 * s, dz,
        {geo: GEO.cyl, rough: .9})
      F(detail, .09, .7 * s, .09, 0x4a3626, dx, .85 * s, dz, {geo: GEO.cyl})
      for (let i = 0; i < 3; i++)
        F(detail, .85 * s, .8 * s, .85 * s, i % 2 ? 0x2e6b3e : 0x3f8a52,
          dx + (i - 1) * .28 * s, (1.45 + (i === 1 ? .3 : 0)) * s, dz,
          {geo: GEO.sphere, rough: .96})
    }
    const floorLamp = (dx, dz) => {
      F(detail, .42, .06, .42, darkMetal, dx, .03, dz, {geo: GEO.cyl})
      F(detail, .06, 1.55, .06, darkMetal, dx, .8, dz, {geo: GEO.cyl})
      F(detail, .52, .42, .52, material(0xffe8c0, {emissive: 0xddaa55, rough: .8}),
        dx, 1.72, dz, {geo: GEO.cone})
    }
    const art = (dx, dz, ry, i, w = 2.2, h = 1.55, dy = 2.15) => {
      const g = new T.Group()
      g.position.set(cx + dx, baseY + dy, cz + dz); g.rotation.y = ry
      detail.add(g)
      box(g, w + .16, h + .16, .08, 0x2b2118, 0, 0, 0)
      box(g, w, h, .05, material(0xffffff, {map: artTex(i + index), rough: .85}), 0, 0, .035)
    }
    const pendant = (dx, dz) => {
      F(detail, .035, .8, .035, darkMetal, dx, H - .55, dz, {geo: GEO.cyl})
      F(detail, .55, .34, .55, trimMat, dx, H - 1.05, dz, {geo: GEO.cone, rough: .45, metal: .3})
      F(detail, .16, .16, .16, bulbMat, dx, H - 1.24, dz, {geo: GEO.sphere})
    }
    const booksOn = (dx, dy, dz, n = 3) => {
      const cols = [0x9c3d38, 0x335270, 0xc08a3e, 0x347b79]
      for (let i = 0; i < n; i++)
        F(detail, .34, .055, .26, cols[(i + index) % 4], dx, dy + i * .058, dz,
          {ry: (i - 1) * .16, rough: .9})
    }

    // ---- furnished interior by type ---------------------------------
    const counter = (dx, dz, w, colour = 0x4a4238) => {
      F(group, w, 1.05, 1.15, colour, dx, .53, dz,
        {rough: .7, collide: [w, 1.1, 1.2], tag: 'prop'})
      F(detail, w + .25, .09, 1.35, material(0xffffff, {map: marbleTex(), rough: .3}),
        dx, 1.1, dz)
    }
    if (type === 'Apartment') {
      rug(-3.8, -3.2, 6.6, 4.8, '#5b3a4a', '#d8c9a8')
      sofa(-3.8, -5.3, 0, 0x33526b)
      table(-3.8, -3.1, 2.0, 1.05, 0x6b4a35); booksOn(-4.3, .83, -3.1)
      F(group, 4.0, .52, .6, 0x3a2e24, -3.8, .26, -1.15, {collide: [4.0, .55, .65], tag: 'prop'})
      F(detail, 3.7, 1.95, .12, material(0x0a121e, {rough: .18, metal: .3, emissive: 0x10202e}),
        -3.8, 1.65, -1.2)
      floorLamp(-6.6, -5.4); plant(-1.2, -5.6)
      // Bed with headboard, pillows, blanket (NE, clear of the stairs).
      F(group, 3.1, .55, 4.3, 0x5a4632, 4.6, .28, -4.6, {collide: [3.2, .8, 4.4], tag: 'prop'})
      F(detail, 2.9, .32, 4.05, 0xe8e2d4, 4.6, .68, -4.6, {rough: .95})
      F(detail, 2.9, .16, 2.5, trimMat, 4.6, .86, -3.85, {rough: .95})
      F(detail, 3.1, 1.35, .18, 0x4a3626, 4.6, .95, -6.8)
      for (const sx of [-1, 1])
        F(detail, 1.15, .24, .72, 0xf4efe2, 4.6 + sx * .72, .92, -6.25, {rough: .96})
      F(detail, .8, .62, .55, 0x6b4a35, 2.55, .31, -6.3)
      F(detail, .3, .42, .3, bulbMat, 2.55, .85, -6.3, {geo: GEO.cone})
      // Kitchen run along the south wall + dining set.
      counter(4.4, 6.55, 6.4, 0x44514e)
      for (let i = 0; i < 4; i++)
        F(detail, 1.3, .78, .06, 0x37423f, 2.0 + i * 1.6, .5, 5.95)
      F(detail, 1.15, .06, .8, 0x22262e, 3.4, 1.16, 6.55, {rough: .3, metal: .4}) // hob
      F(detail, 1.5, 2.15, 1.05, 0xb9c0c6, 7.9, 1.08, 6.5,
        {rough: .35, metal: .55, collide: [1.55, 2.15, 1.1], tag: 'prop'}) // fridge
      table(.6, 3.4, 2.7, 1.5, 0x7a5a3d)
      chair(-.6, 2.35, 0); chair(1.8, 2.35, 0); chair(-.6, 4.45, Math.PI); chair(1.8, 4.45, Math.PI)
      art(-8.9, -2.5, Math.PI / 2, 0); art(1.5, -7.05, 0, 1, 1.7, 1.2)
      pendant(-3.8, -3.2); pendant(.6, 3.4)
    } else if (type === 'Office') {
      rug(0, .5, 11, 6.5, '#334155', '#94a3b8')
      for (let i = 0; i < 3; i++) {
        const dx = -5.2 + i * 4.6
        table(dx, -2.6, 3.6, 1.6, 0x8a7a66)
        for (const sx of [-1, 1]) {
          F(detail, 1.25, .78, .07, material(0x0a1420, {rough: .2, emissive: 0x14324a}),
            dx + sx * .85, 1.28, -3.05)
          F(detail, .12, .42, .12, darkMetal, dx + sx * .85, .98, -3.05)
          F(detail, 1.05, .05, .38, 0x22262e, dx + sx * .85, .82, -2.55)
          chair(dx + sx * .85, -1.45, Math.PI, 0x22262e)
        }
      }
      F(detail, 7.2, 2.3, .14, 0xf2f2ee, -1.5, 2.15, -7.02, {rough: .35}) // whiteboard
      for (let i = 0; i < 5; i++)
        F(detail, 1.1 + (i % 3) * .7, .07, .04, [0xe01b2f, 0x2563eb, 0x0f766e][i % 3],
          -3.9 + i * 1.25, 2.65 - (i % 2) * .55, -6.93)
      shelf(-8.85, 1.5, Math.PI / 2, 5.2)
      table(4.9, 3.6, 4.4, 2.0, 0x6b4a35)
      for (const dx of [3.4, 4.9, 6.4]) { chair(dx, 2.25, 0, 0x374151); chair(dx, 4.95, Math.PI, 0x374151) }
      plant(8.2, -6.2, 1.15); plant(-8.3, 6.3)
      F(detail, 1.0, 1.5, .9, 0xd8d8d2, -7.6, .75, -6.2, {rough: .5, metal: .3}) // printer
      pendant(-3, -2.6); pendant(2.5, -2.6); pendant(4.9, 3.6)
    } else if (type === 'Cafe') {
      rug(0, 2.2, 12, 6.8, '#6b3a24', '#e8d9b8')
      counter(-1.2, -5.9, 9.5, 0x6b3a24)
      F(detail, 9.8, 1.5, .18, material(0xffffff, {map: menuTex(), rough: .85}), -1.2, 2.85, -7.05)
      // Espresso machine, pastry case, cups.
      F(detail, 1.7, .85, .95, 0xb9c0c6, -4.6, 1.58, -6.0, {rough: .3, metal: .65})
      F(detail, .5, .4, .3, 0x22262e, -4.6, 1.32, -5.45)
      F(detail, 2.6, .62, 1.0, glassMat, .6, 1.46, -5.85)
      for (let i = 0; i < 5; i++)
        F(detail, .34, .2, .34, [0xd9a05b, 0xb56847, 0xe8c98a][i % 3], -.35 + i * .48, 1.28, -5.85,
          {geo: GEO.sphere, rough: .85})
      for (let i = 0; i < 4; i++)
        F(detail, .16, .2, .16, 0xf4efe2, 3.2 + i * .42, 1.25, -5.7, {geo: GEO.cyl})
      shelf(6.9, -6.9, 0, 3.4)
      for (const [dx, dz] of [[-6, .6], [-2, 1.6], [2.2, .8], [6, 1.8], [-4, 4.6], [.4, 5.2], [4.8, 5.0]]) {
        F(group, 1.65, .09, 1.65, 0xe8e0d0, dx, .76, dz,
          {geo: GEO.cyl, rough: .45, collide: [1.55, .85, 1.55], tag: 'prop'})
        F(detail, .12, .72, .12, darkMetal, dx, .38, dz, {geo: GEO.cyl})
        chair(dx - 1.25, dz, Math.PI / 2, 0x7a5a3d)
        chair(dx + 1.25, dz, -Math.PI / 2, 0x7a5a3d)
        F(detail, .17, .13, .17, 0xf4efe2, dx + .3, .87, dz + .2, {geo: GEO.cyl})
      }
      plant(-8.4, 6.4, 1.2); plant(8.4, -3.4)
      pendant(-4.5, -5.2); pendant(-1.2, -5.2); pendant(2.1, -5.2); pendant(0, 2.4)
    } else if (type === 'Penthouse') {
      rug(-3.4, -2.6, 8.5, 6.2, '#2c2438', '#c4a1ff')
      sofa(-3.4, -5.4, 0, 0x3b2d4f)
      sofa(-7.6, -2.2, Math.PI / 2, 0x4a3a5e)
      table(-3.6, -2.8, 2.6, 1.3, 0x241a30); booksOn(-4.3, .83, -2.8, 4)
      // Fireplace on the west wall with a glowing firebox.
      F(group, .7, 2.2, 3.2, stone, -9.0, 1.1, 1.8, {collide: [.8, 2.2, 3.3], tag: 'prop'})
      F(detail, .3, 1.0, 1.7, material(0x2a1408, {emissive: 0xcc5510, rough: .9}), -8.62, .62, 1.8)
      F(detail, .9, .16, 3.5, 0x4a3626, -8.95, 2.28, 1.8)
      art(-9.05, 1.8, Math.PI / 2, 2, 2.4, 1.5, 3.15)
      // Pool table centre-east.
      F(group, 4.6, .85, 2.5, 0x14532d, 3.6, .62, .4, {rough: .85,
        collide: [4.7, 1.0, 2.6], tag: 'prop'})
      F(detail, 4.85, .16, 2.75, 0x4a2e1e, 3.6, 1.08, .4)
      F(detail, 4.25, .07, 2.15, 0x1a6b3c, 3.6, 1.18, .4, {rough: .95})
      for (let i = 0; i < 6; i++)
        F(detail, .17, .17, .17, [0xf4efe2, 0xe01b2f, 0x2563eb, 0xf59e0b, 0x111111, 0x7c3aed][i],
          2.4 + (i % 3) * .55, 1.3, .1 + Math.floor(i / 3) * .55, {geo: GEO.sphere, rough: .3})
      // Bar with bottles and stools, south-east.
      counter(4.6, 6.5, 6.8, 0x241a30)
      for (let i = 0; i < 7; i++)
        F(detail, .17, .62, .17, [0x14532d, 0x7c2d12, 0x1e3a5f, 0x713f12][i % 4],
          2.2 + i * .8, 1.46, 6.75, {geo: GEO.cyl, rough: .25})
      for (const dx of [2.6, 4.6, 6.6]) {
        F(detail, .62, .1, .62, 0x5b2333, dx, .82, 5.35, {geo: GEO.cyl, rough: .8})
        F(detail, .09, .8, .09, darkMetal, dx, .4, 5.35, {geo: GEO.cyl})
      }
      floorLamp(-.6, -6.2); plant(8.3, -6.3, 1.25)
      pendant(3.6, .4); pendant(-3.4, -2.8)
    } else if (type === 'Library') {
      rug(0, .8, 11.5, 7.5, '#3d2c22', '#c9a86a')
      shelf(-3.2, -6.95, 0, 7.6); shelf(4.6, -6.95, 0, 5.6)
      shelf(-8.9, -.5, Math.PI / 2, 7.5)
      shelf(8.9, 4.6, -Math.PI / 2, 4.2)
      for (const [dx, dz] of [[-3.4, .4], [2.8, .4], [-.3, 4.3]]) {
        table(dx, dz, 4.2, 1.7, 0x5a4632)
        chair(dx - 1.3, dz - 1.35, 0, 0x4a3626); chair(dx + 1.3, dz - 1.35, 0, 0x4a3626)
        chair(dx - 1.3, dz + 1.35, Math.PI, 0x4a3626); chair(dx + 1.3, dz + 1.35, Math.PI, 0x4a3626)
        F(detail, .55, .5, .55, material(0x2e6b3e, {emissive: 0x1d4d2a, rough: .6}),
          dx, 1.28, dz, {geo: GEO.cone})
        F(detail, .07, .55, .07, 0x8a6a2a, dx, .95, dz, {geo: GEO.cyl, metal: .6})
        booksOn(dx - 1.6, .83, dz + .3, 4); booksOn(dx + 1.7, .83, dz - .3, 3)
      }
      sofa(6.4, -3.4, -Math.PI / 2, 0x5b3a2e)
      floorLamp(6.4, -5.9); plant(-8.2, 6.4, 1.15)
      F(detail, 1.15, 1.15, .12, 0xe8e2d4, 0, 3.2, -7.08, {geo: GEO.cyl, rx: Math.PI / 2})
      pendant(-3.4, .4); pendant(2.8, .4)
    } else { // Gym
      F(detail, 13, .05, 9.5, material(0x2c3138, {rough: .96}), -.5, .03, .4)
      for (let i = 0; i < 4; i++)
        F(detail, 2.6, .07, 1.7, [0x335270, 0x7a2e35, 0x2f5d5a, 0x5b4a68][i],
          -5.6 + i * 3.1, .06, 3.6, {rough: .96})
      // Mirror wall north + accent stripe.
      F(detail, 12.5, 2.2, .08, material(0xbcd2de, {rough: .06, metal: .85}), -1.5, 1.95, -7.05)
      F(detail, 12.5, .3, .1, trimMat, -1.5, 3.22, -7.05)
      for (let i = 0; i < 3; i++) { // treadmills facing the mirror
        const dx = -5.8 + i * 3.4
        F(group, 1.05, .32, 2.5, 0x22262e, dx, .18, -4.9,
          {rough: .6, collide: [1.15, .9, 2.6], tag: 'prop'})
        F(detail, .92, .06, 2.1, 0x111418, dx, .36, -4.75)
        for (const sx of [-1, 1])
          F(detail, .08, 1.15, .08, darkMetal, dx + sx * .48, .85, -6.0)
        F(detail, 1.15, .62, .12, material(0x141a22, {rough: .25, emissive: 0x0e2a3a}),
          dx, 1.55, -6.05, {rx: -.22})
      }
      // Bench + dumbbell rack east, bike west, punching bag.
      F(group, .75, .55, 2.6, 0x374151, 5.6, .42, -1.2, {collide: [.85, .8, 2.7], tag: 'prop'})
      F(group, 2.6, 1.05, .7, 0x22262e, 7.6, .53, 2.6, {collide: [2.7, 1.1, .8], tag: 'prop'})
      for (let i = 0; i < 6; i++) {
        F(detail, .34, .34, .34, 0x14161a, 6.6 + i * .42, 1.22, 2.6, {geo: GEO.sphere, rough: .5, metal: .4})
        F(detail, .26, .26, .26, 0x2b2f36, 6.6 + i * .42, .72, 2.98, {geo: GEO.sphere, rough: .5, metal: .4})
      }
      F(group, .62, 1.05, 1.7, 0x9c3d38, -7.9, .55, -3.4, {collide: [.75, 1.2, 1.8], tag: 'prop'})
      F(detail, .55, .14, .9, 0x22262e, -7.9, 1.32, -3.9)
      F(detail, .07, 1.1, .07, darkMetal, 1.8, H - .7, 5.6, {geo: GEO.cyl})
      F(detail, .62, 1.5, .62, 0x7a2e35, 1.8, H - 2.0, 5.6, {geo: GEO.cyl, rough: .85})
      plant(8.4, 6.4); pendant(-3, .5); pendant(3.5, .5)
    }
    // Ceiling lights + interior point light (distance-gated in step).
    for (const dx of [-W / 4, W / 4])
      Dt(2.6, .09, 1.1, material(0xfff2c4, {emissive: 0xccaa55}), cx + dx, floorY + H - .22, cz)
    const light = new T.PointLight(0xffe2b0, 0, 36, 1.6)
    light.position.set(cx, floorY + H - .8, cz)
    group.add(light)

    // ---- street storefront pavilion (lift lobby / shop) -------------
    const street = {x: roof.x + roof.w / 2 + 7, z: roof.z}
    const sx = street.x, sz = street.z
    const S = (w, h, d, c, x, y, z, o) => box(streetGroup, w, h, d, c, x, y, z, o)
    const SD = (w, h, d, c, x, y, z, o) => box(streetDetail, w, h, d, c, x, y, z, o)
    S(7.6, .22, 5.8, stone, sx, .11, sz, {collide: [7.6, .22, 5.8]})
    S(7.0, .07, 5.0, material(0xffffff, {map: tileTex(), rough: .45}), sx, .25, sz)
    S(.35, 3.9, 5.2, brickSide, sx - 3.5, 1.95, sz, {collide: true})          // back
    for (const side of [-1, 1])
      S(7.2, 3.9, .35, brick, sx, 1.95, sz + side * 2.6, {collide: true})    // sides
    S(7.7, .35, 5.9, darkMetal, sx, 4.05, sz, {collide: true})               // roof slab
    S(7.9, .22, 6.1, trimMat, sx, 3.82, sz)                                  // fascia band
    // Glazed front (+x) with a door gap at z +0.5..+2.1.
    S(.3, .75, 3.1, brickSide, sx + 3.5, .55, sz - 1.05, {collide: true})
    S(.3, .75, .5, brickSide, sx + 3.5, .55, sz + 2.35, {collide: true})
    S(.3, .85, 5.2, brickSide, sx + 3.5, 3.45, sz, {collide: true})
    const frontGlass = (z0, z1) => {
      const w = z1 - z0
      S(.1, 2.05, w, glassMat, sx + 3.5, 1.95, sz + (z0 + z1) / 2,
        {collide: [.16, 2.05, w], tag: 'building'})
      for (let i = 0; i <= Math.max(1, Math.round(w / 1.1)); i++)
        SD(.2, 2.2, .12, darkMetal, sx + 3.5, 1.95, sz + z0 + w * i / Math.max(1, Math.round(w / 1.1)))
    }
    frontGlass(-2.6, .5)
    frontGlass(2.1, 2.6)
    SD(.2, 3.1, .16, darkMetal, sx + 3.5, 1.75, sz + .5)
    SD(.2, 3.1, .16, darkMetal, sx + 3.5, 1.75, sz + 2.1)
    // Awning, sign board, lanterns over the shopfront.
    SD(1.7, .13, 5.6, trimMat, sx + 4.15, 2.92, sz, {rz: -.3, rough: .85})
    const shopSign = mesh(GEO.plane, 5.4, .62, 1, material(0xffffff, {
      map: signTex(type + ' · lift', '#14181f', accentCss[index]), rough: .6}),
      sx + 3.98, 3.82, sz, {ry: Math.PI / 2})
    streetDetail.add(shopSign)
    for (const dz of [-2.2, 2.2]) {
      SD(.15, .32, .15, darkMetal, sx + 3.75, 2.8, sz + dz)
      SD(.1, .18, .1, bulbMat, sx + 3.75, 2.77, sz + dz)
    }
    // Shop interior visible through the glass: counter, shelves, poster.
    S(1.1, 1.05, 3.6, 0x4a4238, sx - 2.6, .8, sz - .4, {collide: [1.15, 1.1, 3.65], tag: 'prop'})
    SD(1.3, .08, 3.8, material(0xffffff, {map: marbleTex(), rough: .3}), sx - 2.6, 1.36, sz - .4)
    SD(.4, 2.5, 4.4, 0x4a3626, sx - 3.2, 1.55, sz + .2)
    SD(.07, 2.25, 4.1, material(0xffffff, {map: booksTex(), rough: .9}), sx - 2.97, 1.5, sz + .2)
    const poster = mesh(GEO.plane, 1.7, 1.25, 1, material(0xffffff, {
      map: artTex(index + 1), rough: .85}), sx + .4, 2.1, sz - 2.4)
    streetDetail.add(poster)
    SD(.55, .6, .55, 0x9a5a40, sx + 2.6, .58, sz - 1.9, {geo: GEO.cyl, rough: .9})
    SD(.68, .72, .68, 0x2e6b3e, sx + 2.45, 1.42, sz - 2.0, {geo: GEO.sphere, rough: .96})
    SD(1.5, .08, 1.5, 0xe8e0d0, sx + 1.2, 1.02, sz + 1.3, {geo: GEO.cyl, rough: .45})
    SD(.12, .72, .12, darkMetal, sx + 1.2, .62, sz + 1.3, {geo: GEO.cyl})
    for (const dz of [-1.2, 1.2]) {
      SD(.035, .7, .035, darkMetal, sx, 3.5, sz + dz, {geo: GEO.cyl})
      SD(.5, .32, .5, trimMat, sx, 3.05, sz + dz, {geo: GEO.cone, rough: .45, metal: .3})
      SD(.15, .15, .15, bulbMat, sx, 2.88, sz + dz, {geo: GEO.sphere})
    }
    const kioskSign = label(type + ' lift', accentCss[index])
    kioskSign.scale.set(15, 3.75, 1)
    kioskSign.position.set(sx, 6.6, sz)
    streetGroup.add(kioskSign)
    const shopLight = new T.PointLight(0xffe2b0, 0, 20, 1.7)
    shopLight.position.set(sx, 3.1, sz)
    streetGroup.add(shopLight)

    // ---- two residents wandering the furnished interior -------------
    const waypoints = [[-4.2, .4], [-.5, 2.6], [3.4, -.6], [0, -3.4], [-5.8, 3.2], [4.6, 3.4]]
    const npcs = [0, 1].map(k => {
      const fig = makeFigure({detailed: !ctx.low, seed: 101 + index * 37 + k * 613})
      fig.group.position.set(cx + waypoints[k * 3][0], baseY, cz + waypoints[k * 3][1])
      group.add(fig.group)
      return {...fig, target: null, wait: k * 1.7, stride: k * 2.4,
        speed: 1.08 + k * .22, yaw: k * 2.1}
    })

    mergeStatic(detail)
    mergeStatic(group, new Set([detail, light, ...panes.map(p => p.mesh),
      ...npcs.map(n => n.group)]))
    mergeStatic(streetDetail)
    mergeStatic(streetGroup, new Set([streetDetail, shopLight]))
    ctx.scene.add(group, far, streetGroup)
    buildings.push({type, group, detail, far, streetGroup, streetDetail, colliders, panes,
      light, shopLight, centre: {x: cx, z: cz}, floorY, W, D, lift, street, beacon,
      npcs, npc: npcs[0], waypoints})
  })

  let liftCooldown = 0, elapsed = 0
  const shards = []
  function breakPane(pane) {
    pane.broken = true
    pane.mesh.visible = false
    for (let i = 0; i < 14; i++) {
      const shard = mesh(GEO.box, .16, .24, .03,
        material(0xcfeaf5, {opacity: .75, rough: .15}), pane.x, pane.y, pane.z)
      ctx.scene.add(shard)
      shards.push({mesh: shard, vx: (Math.random() - .5) * 5, vy: Math.random() * 3,
        vz: (Math.random() - .5) * 5, life: 1.1})
    }
  }
  const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t
  function step(dt, player, action, input, lamp = 0) {
    elapsed += dt; liftCooldown -= dt
    for (const b of buildings) {
      const roofDist = Math.hypot(player.x - b.centre.x, player.y - b.floorY,
        player.z - b.centre.z)
      const streetDist = Math.hypot(player.x - b.street.x, player.y - 2, player.z - b.street.z)
      b.group.visible = roofDist < INTERIOR_LOD.building
      b.detail.visible = roofDist < INTERIOR_LOD.detail
      b.streetGroup.visible = streetDist < INTERIOR_LOD.street
      b.streetDetail.visible = streetDist < INTERIOR_LOD.streetDetail
      b.light.intensity = roofDist < INTERIOR_LOD.light ? 14 + 46 * lamp : 0
      b.shopLight.intensity = streetDist < 60 ? 8 + 26 * lamp : 0
      b.beacon.material.opacity = .10 + .08 * Math.sin(elapsed * 2.4)
      // Residents: wander between waypoints, idle and look about.
      if (roofDist < INTERIOR_LOD.npcUpdate) for (const npc of b.npcs) {
        npc.setDetail(roofDist < INTERIOR_LOD.npcDetail)
        const pos = npc.group.position
        if (!npc.target || npc.wait > 0) {
          npc.wait -= dt
          poseFigure(npc, 'idle', elapsed * .9 + npc.stride)
          if (npc.wait <= 0) {
            const [dx, dz] = b.waypoints[Math.floor(Math.random() * b.waypoints.length)]
            npc.target = {x: b.centre.x + dx, z: b.centre.z + dz}
          }
        } else {
          const dx = npc.target.x - pos.x, dz = npc.target.z - pos.z
          const d = Math.hypot(dx, dz)
          if (d < .35) { npc.target = null; npc.wait = 1.6 + Math.random() * 3.2 }
          else {
            pos.x += dx / d * npc.speed * dt
            pos.z += dz / d * npc.speed * dt
            npc.yaw = angleLerp(npc.yaw, Math.atan2(dx, dz), Math.min(1, dt * 6))
            npc.group.rotation.y = npc.yaw
            npc.stride += dt * npc.speed * 3.6
            poseFigure(npc, 'walk', npc.stride)
          }
        }
      }
      // Breakable glass.
      if (roofDist < 40) for (const pane of b.panes) {
        if (pane.broken) continue
        const d = Math.hypot(player.x - pane.x, player.y + .9 - pane.y, player.z - pane.z)
        if (d < 1.15 && glassBreaks(motor.velocity.length())) breakPane(pane)
      }
      // Elevator: jump inside the cab to ride down; jump in/at the
      // street storefront to ride up.
      if (liftCooldown <= 0 && input?.jumpDown) {
        const inCab = Math.abs(player.x - b.lift.x) < 1.7 &&
          Math.abs(player.z - b.lift.z) < 1.7 && Math.abs(player.y - b.floorY) < 2.2
        const atShop = Math.hypot(player.x - b.street.x, player.z - b.street.z) < 4.6 &&
          player.y < 5
        if (inCab) {
          respawn([b.street.x + 5.6, .15, b.street.z + 1.3], motor.yaw)
          liftCooldown = 1.2
        } else if (atShop) {
          respawn([b.lift.x, b.floorY + .25, b.lift.z], motor.yaw)
          liftCooldown = 1.2
        }
      }
    }
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i]; s.life -= dt; s.vy -= 18 * dt
      s.mesh.position.x += s.vx * dt
      s.mesh.position.y += s.vy * dt
      s.mesh.position.z += s.vz * dt
      s.mesh.rotation.x += dt * 7; s.mesh.rotation.z += dt * 5
      if (s.life <= 0) { ctx.scene.remove(s.mesh); shards.splice(i, 1) }
    }
  }
  function shapes() {
    const out = []
    for (const b of buildings)
      for (const c of b.colliders)
        if (!(c.tag === 'glass' && b.panes.some(p => p.collider === c && p.broken))) out.push(c)
    return out
  }
  return {step, shapes, buildings}
}

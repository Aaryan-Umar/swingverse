import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {makeFigure, poseFigure} from './npc-figure.js'
import {createEntryGuide} from '../hud.js'
import {MAP_ENTRY_LEGEND} from '../map-places.js'
import {createInspectionObjects} from './inspection.js'

// Ten explorable rooftop buildings (apartment, office, cafe, penthouse,
// library, gym, bakery, clinic, arcade, hotel lobby) on large flat
// roofs near the summit, each with a furnished interior, two animated
// residents, a dressed facade (sourced CC0 PBR brick/concrete, framed/
// mullioned windows, cornice, awning, signage, roof deck with
// planters/AC/string lights, plus per-type dressing: striped bakery
// awning, clinic cross, arcade neon, hotel canopy) and an enterable
// explorable ground floor at its base: street door, lobby, a themed
// room, stairs and the lift core. Enter through the street door, then
// jump in the ground lift / stair landing to ride to the upper floor;
// the upper door, breakable windows and roof hatch remain. Walls/floors/furniture are dynamic colliders via ctx.movers.
//
// Surfaces are asset-based: CC0 PBR sets pulled by scripts/textures.mjs
// into art/textures/ (Poly Haven / ambientCG, colour+normal+roughness,
// 512px WebP, ~620 KiB for the six sets added with the new buildings;
// see art/textures/LICENSES.md). They load as separate Vite assets on
// first use; signage/menus/screens stay procedural canvas textures.
//
// Perf: shared unit geometries + cached materials, static geometry
// merged per material; whole buildings cull past 300 m, small detail
// past 95 m, resident face/accessory detail past 55 m, and the
// interior point light only burns within 75 m. Beacon + sign stay
// visible from afar so the buildings remain findable.
export const INTERIOR_TYPES = ['Apartment', 'Office', 'Cafe', 'Penthouse', 'Library', 'Gym',
  'Bakery', 'Clinic', 'Arcade', 'Hotel']
// Resident role hook per type (future dialogue/quest wiring reads this
// off buildings[i].role; today it just labels the two wanderers).
export const INTERIOR_ROLES = {Apartment: 'tenant', Office: 'worker', Cafe: 'barista',
  Penthouse: 'owner', Library: 'librarian', Gym: 'trainer', Bakery: 'baker',
  Clinic: 'nurse', Arcade: 'attendant', Hotel: 'concierge'}
export const INTERIOR_LOD = {building: 195, detail: 72, street: 165, streetDetail: 72,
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

// ---- entry guidance geometry (pure, tested) -----------------------
// Markers show only near their building; prompts only near an entry.
export const ENTRY_MARKER_RANGE = 95
export const HATCH_W = 4.6, HATCH_D = 5.6
// Stairs to the hatch climb southward, low at the north end to the
// top step directly under the hatch gap. (They used to climb north
// under the solid roof slab, so the hatch could be dropped through
// but never climbed out of.) Head clearance: the highest step still
// under the slab (dz 1.56, top floorY+2.41) leaves ~1.85 m.
export function hatchStairs(W, D, H) {
  return Array.from({length: 9}, (_, i) =>
    ({dx: W / 2 - 1.9, dy: .35 + i * (H / 9), dz: -2.2 + i * .94}))
}
// Every way in/out of one building, in world metres. The street door
// is the map marker / waypoint target; the pavilion centre is where
// the lift trigger lives.
export function entryPoints({cx, cz, floorY, W, D, H = 4.4, pavilion, lift}) {
  return {
    door: {x: cx, y: floorY, z: cz + D / 2},
    hatch: {x: cx + W / 2 - HATCH_W / 2, y: floorY + H, z: cz + D / 2 - HATCH_D / 2},
    streetDoor: {x: pavilion.x + 3.5, y: 0, z: pavilion.z + 1.3},
    pavilion: {x: pavilion.x, y: 0, z: pavilion.z},
    lift: {x: lift.x, y: floorY, z: lift.z}
  }
}
export const GROUND_FLOOR = {w:7.6,d:9.6,h:4.2,door:{dx:3.5,dz:1.3},
  partitionZ:-1.4,doorwayX:.8,lift:{dx:-2.55,dz:2.75},stairs:{x0:2.65,x1:-2.35,z:3.9,steps:9}}
// Walkable centre-line route, relative to the ground-floor centre:
// street -> door -> lobby -> themed room, and lobby -> stairs -> lift.
export function groundFloorRoute() {
  return {
    room:[[5.8,1.3],[3.5,1.3],[1.7,1.0],[.8,-.5],[.8,-2.2],[-.6,-3.1]],
    lift:[[1.7,1.0],[2.75,2.65],[2.65,3.9],[.4,3.9],[-2.35,3.9],[-2.55,2.75]]
  }
}
// Distance from the player's chest to the nearest point of a window
// pane. Breaking used to measure to the pane's centre only, so a
// fast hit anywhere off-centre bounced off unbreakable glass.
export function paneDistance(pane, player) {
  const clamp = (v, c, half) => Math.max(c - half, Math.min(c + half, v))
  return Math.hypot(player.x - clamp(player.x, pane.x, pane.w / 2),
    player.y + .9 - clamp(player.y + .9, pane.y, .95),
    player.z - clamp(player.z, pane.z, pane.d / 2))
}
// Which entry prompt (if any) fits where the player is. Pure over
// building records {type, centre, floorY, W, D, entry}.
export function guideState(buildings, player) {
  let best = null
  const consider = (rank, kind, b, dist, nearDist) => {
    if (!best || rank < best.rank || (rank === best.rank && dist < best.dist))
      best = {rank, kind, name: b.type, dist, nearDist}
  }
  for (const b of buildings) {
    const e = b.entry
    if (!e) continue
    const roofDist = Math.hypot(player.x - b.centre.x, player.y - b.floorY,
      player.z - b.centre.z)
    const streetDist = Math.hypot(player.x - e.pavilion.x, player.y - 2,
      player.z - e.pavilion.z)
    const nearDist = Math.min(roofDist, streetDist)
    const inside = Math.abs(player.x - b.centre.x) < b.W / 2 &&
      Math.abs(player.z - b.centre.z) < b.D / 2 &&
      player.y > b.floorY - 1.5 && player.y < b.floorY + (b.H ?? 4.4)
    if (inside) {
      const liftDist = Math.hypot(player.x - e.lift.x, player.z - e.lift.z)
      if (liftDist < 2.8) consider(0, 'lift', b, liftDist, nearDist)
      else consider(2, 'inside', b, roofDist, nearDist)
      continue
    }
    if (player.y < 5 && Math.abs(player.x - e.pavilion.x) < GROUND_FLOOR.w/2 &&
        Math.abs(player.z - e.pavilion.z) < GROUND_FLOOR.d/2) {
      const liftDist = Math.hypot(player.x-(e.pavilion.x+GROUND_FLOOR.lift.dx),
        player.z-(e.pavilion.z+GROUND_FLOOR.lift.dz))
      const stairDist = Math.hypot(player.x-(e.pavilion.x+GROUND_FLOOR.stairs.x1),
        player.z-(e.pavilion.z+GROUND_FLOOR.stairs.z))
      if (liftDist < 2.2 || stairDist < 1.8) consider(0,'groundLift',b,Math.min(liftDist,stairDist),nearDist)
      else consider(0,'ground',b,streetDist,nearDist)
    }
    else if (player.y < 8) {
      const d = Math.hypot(player.x - e.streetDoor.x, player.z - e.streetDoor.z)
      if (d < 13) consider(1, 'streetDoor', b, d, nearDist)
    }
    if (player.y > b.floorY - 3) {
      const doorDist = Math.hypot(player.x - e.door.x, player.z - e.door.z)
      if (doorDist < 14 && player.z > b.centre.z)
        consider(1, 'door', b, doorDist, nearDist)
      const hatchDist = Math.hypot(player.x - e.hatch.x, player.z - e.hatch.z)
      if (hatchDist < 9 && player.y > b.floorY + 2.9)
        consider(1, 'hatch', b, hatchDist, nearDist)
    }
    if ((roofDist < 30 && player.y > b.floorY - 16) ||
        (streetDist < 30 && player.y < 10))
      consider(3, 'near', b, nearDist, nearDist)
  }
  return best
}
// Where the street lift pavilion stands. The default spot (just east
// of the host building) can be inside a neighbouring building in a
// dense block, which would seal the street entrance. Search nearby
// offsets for a footprint clear of building shapes (and of pavilions
// already placed), preferring the closest to the default spot.
export function choosePavilionSpot(shapes, host, taken = []) {
  const base = {x: host.x + host.w / 2 + 7, z: host.z}
  const clear = (x, z) => {
    // Pavilion footprint 7.6 x 5.8 plus door apron to the east.
    const x0 = x - 4.3, x1 = x + 6.3, z0 = z - 5.4, z1 = z + 5.4
    for (const s of shapes) {
      if (s.tag !== 'building' || !(s.maxY > 4)) continue
      if (s.x + s.w / 2 > x0 && s.x - s.w / 2 < x1 &&
          s.z + s.d / 2 > z0 && s.z - s.d / 2 < z1) return false
    }
    return !taken.some(t => Math.abs(t.x - x) < 10 && Math.abs(t.z - z) < 12)
  }
  if (clear(base.x, base.z)) return base
  const offsets = []
  for (const dz of [-11, 11, -22, 22, -33, 33, -44, 44])
    offsets.push([0, dz], [9, dz], [-4, dz])
  for (const dx of [9, 18, 27]) offsets.push([dx, 0])
  for (const [dx, dz] of offsets)
    if (clear(base.x + dx, base.z + dz)) return {x: base.x + dx, z: base.z + dz}
  return base // nowhere clear nearby: keep the default, markers still guide
}

// ---- shared geometry / materials / procedural textures -------------
const GEO = {
  box: new T.BoxGeometry(1, 1, 1),
  cyl: new T.CylinderGeometry(.5, .5, 1, 16),
  sphere: new T.SphereGeometry(.5, 16, 12),
  cone: new T.CylinderGeometry(.18, .5, 1, 16),
  plane: new T.PlaneGeometry(1, 1),
  torus: new T.TorusGeometry(.42, .08, 10, 24),
  torusThin: new T.TorusGeometry(.47, .03, 8, 36)
}
// Sourced CC0 PBR sets (art/textures/, pulled by scripts/textures.mjs).
// new URL(...) lets Vite emit each WebP as its own /assets file, fetched
// only when interiors are built; in node/tests there is no document, so
// materials fall back to their flat tint and nothing is fetched.
// Literal URLs: Vite only emits new URL() assets it can read statically.
const PBR = {
  brick: {color: new URL('../../art/textures/ambientcg-bricks097/color.webp', import.meta.url).href, normal: new URL('../../art/textures/ambientcg-bricks097/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/ambientcg-bricks097/roughness.webp', import.meta.url).href},
  darkBrick: {color: new URL('../../art/textures/polyhaven-dark-brick-wall/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-dark-brick-wall/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-dark-brick-wall/roughness.webp', import.meta.url).href},
  concrete: {color: new URL('../../art/textures/polyhaven-concrete-wall-008/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-concrete-wall-008/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-concrete-wall-008/roughness.webp', import.meta.url).href},
  paving: {color: new URL('../../art/textures/ambientcg-pavingstones036/color.webp', import.meta.url).href, normal: new URL('../../art/textures/ambientcg-pavingstones036/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/ambientcg-pavingstones036/roughness.webp', import.meta.url).href},
  woodFloor: {color: new URL('../../art/textures/polyhaven-wooden-floor-02/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-wooden-floor-02/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-wooden-floor-02/roughness.webp', import.meta.url).href},
  marble: {color: new URL('../../art/textures/polyhaven-marble-tiles/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-marble-tiles/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-marble-tiles/roughness.webp', import.meta.url).href},
  diamondTile: {color: new URL('../../art/textures/polyhaven-interior-tiles/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-interior-tiles/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-interior-tiles/roughness.webp', import.meta.url).href},
  terrazzo: {color: new URL('../../art/textures/polyhaven-terrazzo-tiles/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-terrazzo-tiles/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-terrazzo-tiles/roughness.webp', import.meta.url).href},
  carpet: {color: new URL('../../art/textures/ambientcg-carpet016/color.webp', import.meta.url).href, normal: new URL('../../art/textures/ambientcg-carpet016/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/ambientcg-carpet016/roughness.webp', import.meta.url).href}
}
const pbrCache = new Map()
function pbrTex(set, map, rx, ry) {
  if (typeof document === 'undefined') return null
  const key = `${set}/${map}/${rx}/${ry}`
  if (!pbrCache.has(key)) {
    const tex = new T.TextureLoader().load(PBR[set][map])
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.repeat.set(rx, ry)
    tex.anisotropy = 8
    if (map === 'color') tex.colorSpace = T.SRGBColorSpace
    pbrCache.set(key, tex)
  }
  return pbrCache.get(key)
}
// A full PBR material from a pulled set: colour + normal + roughness.
function pbrMaterial(set, rx, ry, {tint = 0xffffff, rough = 1, metal = 0,
  normalScale = .8} = {}) {
  return material(tint, {rough, metal, map: pbrTex(set, 'color', rx, ry),
    normal: pbrTex(set, 'normal', rx, ry),
    roughMap: pbrTex(set, 'roughness', rx, ry), normalScale})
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
const menuTex = (title = 'MENU', items = ['espresso', 'flat white', 'matcha',
  'croissant', 'soup of the day']) => canvasTex(`menu${title}`, 512, 256, (g, w, h) => {
  g.fillStyle = '#1c1c22'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#f5e9d0'; g.font = '800 44px system-ui,sans-serif'
  g.textAlign = 'center'; g.fillText(title, w / 2, 56)
  g.font = '600 27px system-ui,sans-serif'; g.textAlign = 'left'
  items.forEach((s, i) => {
    g.fillText(s, 48, 108 + i * 30)
    g.textAlign = 'right'; g.fillText(`${3 + i}.50`, w - 48, 108 + i * 30); g.textAlign = 'left'
  })
})
// Arcade cabinet screen: chunky pixel playfield in one hue family.
const screenTex = i => canvasTex(`screen${i}`, 256, 256, (g, w, h) => {
  const pals = [['#0b1026', '#22d3ee', '#f472b6', '#facc15'],
    ['#160b26', '#a78bfa', '#34d399', '#fb7185'],
    ['#0a1f14', '#4ade80', '#facc15', '#38bdf8'],
    ['#260f0b', '#fb923c', '#fde68a', '#f472b6']][i % 4]
  g.fillStyle = pals[0]; g.fillRect(0, 0, w, h)
  let seed = 41 + i * 97
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let y = 0; y < 10; y++) for (let x = 0; x < 12; x++)
    if (rnd() < .42) {
      g.fillStyle = pals[1 + Math.floor(rnd() * 3)]
      g.fillRect(14 + x * 19, 22 + y * 15, 15, 11)
    }
  g.fillStyle = pals[3]; g.fillRect(w / 2 - 26, h - 42, 52, 10)
  g.beginPath(); g.arc(w / 2 + (i % 3 - 1) * 34, h - 78, 9, 0, 7); g.fill()
  g.fillStyle = 'rgba(255,255,255,.9)'; g.font = '800 25px system-ui,sans-serif'
  g.textAlign = 'center'; g.fillText(`${(i + 3) * 1240}`, w / 2, h - 8)
})
const neonTex = (text, colour) => canvasTex(`neon${text}`, 512, 160, (g, w, h) => {
  g.fillStyle = '#0d0d18'; g.fillRect(0, 0, w, h)
  g.font = '800 84px system-ui,sans-serif'; g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.shadowColor = colour; g.shadowBlur = 26
  g.strokeStyle = colour; g.lineWidth = 3
  g.strokeText(text, w / 2, h / 2); g.strokeText(text, w / 2, h / 2)
  g.shadowBlur = 6; g.fillStyle = '#ffffff'
  g.fillText(text, w / 2, h / 2)
})
// Clinic vitals monitor: ECG trace + readouts.
const vitalsTex = () => canvasTex('vitals', 256, 192, (g, w, h) => {
  g.fillStyle = '#07140f'; g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(74,222,128,.25)'; g.lineWidth = 1
  for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke() }
  for (let y = 0; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() }
  g.strokeStyle = '#4ade80'; g.lineWidth = 3; g.beginPath()
  for (let x = 0; x <= w; x += 4) {
    const p = x % 64
    const y = 78 - (p === 28 ? 44 : p === 32 ? -22 : p === 36 ? 12 : 0)
    x ? g.lineTo(x, y) : g.moveTo(x, y)
  }
  g.stroke()
  g.fillStyle = '#4ade80'; g.font = '800 34px system-ui,sans-serif'
  g.fillText('72', 16, 152)
  g.fillStyle = '#38bdf8'; g.fillText('98', 96, 152)
  g.fillStyle = '#f472b6'; g.fillText('120/80', 160, 152)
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
  opacity = 1, side = T.FrontSide, normal = null, roughMap = null,
  normalScale = .8} = {}) {
  const key = `${color}/${rough}/${metal}/${map?.uuid ?? ''}/${normal?.uuid ?? ''}/` +
    `${roughMap?.uuid ?? ''}/${normalScale}/${emissive}/${opacity}/${side}`
  if (!matCache.has(key)) {
    const m = new T.MeshStandardMaterial({color, roughness: rough, metalness: metal,
      emissive, emissiveIntensity: emissive ? .85 : 0,
      transparent: opacity < 1, opacity, side})
    if (map) { m.map = map; if (emissive) m.emissiveMap = map }
    if (normal) { m.normalMap = normal; m.normalScale.setScalar(normalScale) }
    if (roughMap) m.roughnessMap = roughMap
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
    // Frustum-cull merged building parts: with culling off, every
    // furnished interior within the distance radius submitted even
    // behind the camera (~400 draw calls at one roof).
    merged.computeBoundingSphere()
    root.add(m)
  }
}

export async function createInteriors(ctx, {motor, respawn, settings=null, tick=async()=>{}}) {
  const summit = ctx.summit?.position ?? [0, 420, 0]
  const nearby = []
  const found = motor.geo.query(summit[0] - 820, summit[2] - 820,
    summit[0] + 820, summit[2] + 820, nearby)
  // Ten buildings need more roofs: widen the search and relax spacing
  // in steps, keeping the widest-spaced full set (or the best partial).
  let roofs = []
  for (const spacing of [170, 135, 105, 82, 62]) {
    const attempt = chooseRoofs(found, summit, INTERIOR_TYPES.length, spacing)
    if (attempt.length > roofs.length) roofs = attempt
    if (roofs.length >= INTERIOR_TYPES.length) break
  }
  const buildings = []
  const pavilionSpots = []
  let nextId = 920000
  const accents = [0xe01b2f, 0x2563eb, 0xf59e0b, 0x7c3aed, 0x0f766e, 0xdb2777,
    0xd97706, 0x0e7490, 0xc026d3, 0xb45309]
  const accentCss = ['#ff5a6e', '#6ea8ff', '#ffb84d', '#c4a1ff', '#2dd4bf', '#f472b6',
    '#fbbf24', '#22d3ee', '#e879f9', '#f59e0b']
  // Facade tint multiplied over the sourced brick/concrete PBR.
  const facadeTints = [0xd8b8a8, 0xcbb59f, 0xe0b49c, 0xbfa8b8, 0xd6c4a4, 0xd8aca4,
    0xf2ddc4, 0xeef4f2, 0x9a8fb8, 0xe8d3ae]
  const plasterTints = ['#e6ddcb', '#dfe6ea', '#f0e2cc', '#e2d8ea', '#e8e0cc', '#dde8e2',
    '#f6e8d2', '#e4f0ee', '#241a38', '#efe3cc']

  for (const [index, roof] of roofs.entries()) {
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
    // Sourced PBR facade per type: real brick for most, pale concrete
    // panels for the clinic, near-black brick for the arcade.
    const facadeSet = type === 'Clinic' ? 'concrete'
      : type === 'Arcade' ? 'darkBrick' : 'brick'
    const brick = pbrMaterial(facadeSet, 9, 3, {tint: facadeTints[index]})
    const brickSide = pbrMaterial(facadeSet, 7, 3, {tint: facadeTints[index]})
    // Sourced PBR floor per type.
    const floorMat = {
      Apartment: () => pbrMaterial('woodFloor', 4, 3),
      Office: () => pbrMaterial('carpet', 5, 4, {tint: 0x8fa3b8}),
      Cafe: () => pbrMaterial('woodFloor', 4, 3, {tint: 0xe8cdb2}),
      Penthouse: () => pbrMaterial('marble', 5, 4, {tint: 0xcfc4de, rough: .55}),
      Library: () => pbrMaterial('woodFloor', 4, 3, {tint: 0xb98d68}),
      Gym: () => pbrMaterial('terrazzo', 5, 4, {tint: 0x6b7280}),
      Bakery: () => pbrMaterial('diamondTile', 4, 3),
      Clinic: () => pbrMaterial('marble', 6, 5, {tint: 0xdceeea, rough: .45}),
      Arcade: () => pbrMaterial('carpet', 6, 5, {tint: 0x5b3a7a}),
      Hotel: () => pbrMaterial('marble', 6, 5, {tint: 0xf2e6d2, rough: .45})
    }[type]()
    const trim = accents[index]
    const trimMat = material(trim, {rough: .5})
    const stone = material(0x9a958c, {rough: .95})
    const darkMetal = material(0x2b2f36, {rough: .45, metal: .55})
    const roofMat = pbrMaterial('concrete', 6, 5, {tint: 0xa8adb2})
    const glassMat = material(0xa8d4e6, {rough: .08, metal: .25, opacity: .34,
      emissive: 0x1a2a33, side: T.DoubleSide})

    // ---- shell: deck, floor, roof + hatch, walls with openings ----
    B(W + 7, .14, D + 7, pbrMaterial('paving', 7, 6, {tint: 0xcfc8bc}),
      cx, floorY - .05, cz, {collide: [W + 7, .14, D + 7], tag: 'building'})
    B(W, .25, D, 0x6b4a35, cx, floorY, cz, {collide: true})
    B(W - .5, .07, D - .5, floorMat, cx, floorY + .15, cz)
    const hatchW = HATCH_W, hatchD = HATCH_D
    B(W - hatchW, .28, D, roofMat, cx - hatchW / 2, floorY + H, cz, {collide: true})
    B(hatchW, .28, D - hatchD, roofMat, cx + W / 2 - hatchW / 2, floorY + H, cz - hatchD / 2,
      {collide: true})
    // Hatch rim + open hatch door leaning by the gap.
    Dt(hatchW, .18, .22, darkMetal, cx + W / 2 - hatchW / 2, floorY + H + .18, cz + D / 2 - hatchD)
    Dt(.22, .18, hatchD, darkMetal, cx + W / 2 - hatchW, floorY + H + .18, cz + D / 2 - hatchD / 2)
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
    if (type === 'Clinic' || type === 'Bakery')
      Dt(W - .6, 1.5, .09, pbrMaterial(type === 'Clinic' ? 'diamondTile' : 'terrazzo',
        8, 1, {tint: type === 'Clinic' ? 0xdff2ee : 0xf2ddc0, rough: .5}),
        cx, floorY + .95, cz - D / 2 + .24)
    if (type === 'Hotel')
      Dt(W - .6, 1.15, .09, pbrMaterial('marble', 8, 1, {tint: 0xe8dcc4, rough: .45}),
        cx, floorY + .75, cz - D / 2 + .24)
    for (let i = 0; i < 4; i++)
      Dt(.28, .3, D - .6, 0x4a3626, cx - W / 2 + 2.4 + i * (W - 4.8) / 3, floorY + H - .32, cz,
        {rough: .85})
    // Breakable glass with frames, mullions and sills.
    const pane = (x, z, w, d, alongX) => {
      const m = box(group, w, 1.9, d, glassMat, x, floorY + 1.95, z)
      const collider = {id: nextId++, x, y: floorY + 1.95, z, w, h: 1.9, d, yaw: 0,
        vx: 0, vy: 0, vz: 0, tag: 'glass', grip: false, roof: false}
      colliders.push(collider)
      panes.push({mesh: m, collider, broken: false, x, z, y: floorY + 1.95, w, d})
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
    box(doorLeaf, .82, 1.7, .12, glassMat, .55, 1.95, 0)
    // Panel moulding + handle on both faces (the plain back read as a
    // flat slab from inside).
    for (const face of [-1, 1]) {
      for (const [py, ph] of [[1.95, 1.86], [.62, .95]]) {
        box(doorLeaf, .94, .07, .04, darkMetal, .55, py + ph / 2, face * .065)
        box(doorLeaf, .94, .07, .04, darkMetal, .55, py - ph / 2, face * .065)
        box(doorLeaf, .07, ph, .04, darkMetal, .1, py, face * .065)
        box(doorLeaf, .07, ph, .04, darkMetal, 1.0, py, face * .065)
      }
      box(doorLeaf, .3, .06, .06, darkMetal, .92, 1.45, face * .11)
      box(doorLeaf, .07, .22, .07, darkMetal, .8, 1.45, face * .08)
    }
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
    // Per-type facade dressing for the new buildings.
    if (type === 'Bakery') {
      // Striped awning slats over the plain one + A-frame board + crates
      // of baguettes flanking the door.
      for (let i = 0; i < 7; i++)
        Dt(.56, .05, 1.78, i % 2 ? 0xf6ead2 : trimMat, cx - 1.68 + i * .56,
          floorY + 3.47, cz + D / 2 + .8, {rx: .32, rough: .9})
      Dt(1.05, 1.35, .08, material(0xffffff, {
        map: menuTex('FRESH', ['sourdough', 'baguette', 'rye', 'brioche', 'tarts']),
        rough: .85}), cx + 3.1, floorY + .72, cz + D / 2 + 1.7, {rx: -.22})
      Dt(1.05, 1.35, .08, 0x4a3626, cx + 3.1, floorY + .72, cz + D / 2 + 2.05, {rx: .22})
      for (const side of [-1, 1]) {
        Dt(1.15, .55, .8, 0x8a6a44, cx + side * 2.6, floorY + .3, cz + D / 2 + .75,
          {rough: .9})
        for (let i = 0; i < 4; i++)
          Dt(.16, 1.05, .16, 0xd9a05b, cx + side * 2.6 - .36 + i * .24,
            floorY + .95, cz + D / 2 + .75, {geo: GEO.sphere, rz: (i - 1.5) * .14, rough: .85})
      }
    } else if (type === 'Clinic') {
      // Projecting red-cross sign + frosted band across the door glass.
      Dt(.14, 1.5, 1.5, 0xf4f7f5, cx + 3.4, floorY + 3.5, cz + D / 2 + .85, {rough: .5})
      Dt(.18, .95, .3, material(0xd92323, {emissive: 0x7a0d0d, rough: .5}),
        cx + 3.4, floorY + 3.5, cz + D / 2 + .85)
      Dt(.18, .3, .95, material(0xd92323, {emissive: 0x7a0d0d, rough: .5}),
        cx + 3.4, floorY + 3.5, cz + D / 2 + .85)
      Dt(.9, .5, .06, material(0xdff2ee, {opacity: .8, rough: .6}),
        cx - .6, floorY + 2.3, cz + D / 2 + .1)
      Dt(2.6, .5, .12, material(0xffffff, {map: signTex('walk-ins', '#0e3a42', '#a5f3fc'),
        rough: .6}), cx - 3.6, floorY + 2.5, cz + D / 2 + .3)
    } else if (type === 'Arcade') {
      // Neon board over the door + poster cases either side.
      Dt(3.9, 1.1, .18, material(0xffffff, {map: neonTex('ARCADE', '#e879f9'),
        emissive: 0xdddddd, rough: .5}), cx + 6.4, floorY + 2.75, cz + D / 2 + .38)
      for (const side of [-1, 1]) {
        Dt(1.35, 1.9, .14, darkMetal, cx + side * 3.3, floorY + 1.9, cz + D / 2 + .28)
        Dt(1.15, 1.7, .06, material(0xffffff, {map: screenTex(side > 0 ? 1 : 2),
          emissive: 0x999999, rough: .6}), cx + side * 3.3, floorY + 1.9, cz + D / 2 + .37)
      }
    } else if (type === 'Hotel') {
      // Entrance canopy on brass posts, red carpet, vertical banner.
      Dt(4.8, .16, 2.6, 0x3b2d1e, cx, floorY + 3.62, cz + D / 2 + 1.25, {rough: .6})
      Dt(4.9, .3, .14, material(0xc9a227, {rough: .35, metal: .7}),
        cx, floorY + 3.5, cz + D / 2 + 2.52)
      for (const side of [-1, 1])
        Dt(.13, 3.55, .13, material(0xc9a227, {rough: .35, metal: .75}),
          cx + side * 2.25, floorY + 1.78, cz + D / 2 + 2.4, {geo: GEO.cyl})
      Dt(2.2, .05, 3.4, material(0x8a1420, {rough: .96}), cx, floorY + .06, cz + D / 2 + 1.9)
      Dt(.85, 3.1, .12, material(0xffffff, {map: signTex('HOTEL', '#3b2d1e', '#f5d67b'),
        rough: .7}), cx - 4.1, floorY + 2.2, cz + D / 2 + .32, {rz: Math.PI / 2})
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
    // Stairs up to the hatch along the east wall, with a handrail:
    // low at the north end, top step under the hatch (hatchStairs).
    for (const [i, st] of hatchStairs(W, D, H).entries()) {
      B(2.0, .22, 1.05, material(0xffffff, {map: woodTex(1, 1), rough: .7}),
        cx + st.dx, floorY + st.dy, cz + st.dz, {collide: true})
      if (i % 2 === 0) Dt(.07, 1.0, .07, darkMetal, cx + st.dx - 1.05,
        floorY + st.dy + .55, cz + st.dz)
    }
    Dt(.08, .08, 8.6, darkMetal, cx + W / 2 - 2.95, floorY + 3.2, cz + 1.56, {rx: -.48})
    // Elevator cab, SW corner: framed, lit, floor indicator.
    const lift = {x: cx - W / 2 + 2.1, z: cz + D / 2 - 2.1}
    B(3.4, H, .3, 0x3a4048, lift.x, wy, lift.z - 1.7, {collide: true, rough: .4, metal: .5})
    B(.3, H, 3.4, 0x3a4048, lift.x - 1.7, wy, lift.z, {collide: true, rough: .4, metal: .5})
    B(3.4, .18, 3.4, 0x22262e, lift.x, floorY + H - .1, lift.z)
    Dt(2.4, .08, .5, material(0xfff2c4, {emissive: 0xccaa55}), lift.x, floorY + H - .35, lift.z)
    Dt(.44, .32, .06, darkMetal, lift.x + 1.85, floorY + 2.6, lift.z)
    Dt(.34, .22, .08, material(0x101418, {emissive: trim}), lift.x + 1.85, floorY + 2.6, lift.z)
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
      F(group, 3.1, .55, 4.3, 0x5a4632, 4.6, .28, -4.95, {collide: [3.2, .8, 4.4], tag: 'prop'})
      F(detail, 2.9, .32, 4.05, 0xe8e2d4, 4.6, .68, -4.95, {rough: .95})
      F(detail, 2.9, .16, 2.5, trimMat, 4.6, .86, -4.2, {rough: .95})
      F(detail, 3.1, 1.35, .18, 0x4a3626, 4.6, .95, -7.08)
      for (const sx of [-1, 1])
        F(detail, 1.15, .24, .72, 0xf4efe2, 4.6 + sx * .72, .92, -6.55, {rough: .96})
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
      for (const [dx, dz] of [[-6, .6], [-2, 1.6], [2.2, .8], [6, 1.8], [-4, 4.6], [-1.4, 5.1], [4.8, 5.0]]) {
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
    } else if (type === 'Bakery') {
      const loaf = (dx, dy, dz, s = 1, colour = 0xd9a05b) => {
        F(detail, .62 * s, .34 * s, .36 * s, colour, dx, dy, dz,
          {geo: GEO.sphere, rough: .85})
        F(detail, .4 * s, .05, .07, 0xf2ddae, dx, dy + .16 * s, dz, {rough: .9})
      }
      rug(-1.5, -3.4, 9.5, 1.7, '#8a3b2e', '#f2ddae')
      counter(-1.5, -5.9, 9.5, 0x7a4a2e)
      F(detail, 6.4, 1.45, .16, material(0xffffff, {
        map: menuTex('BAKERY', ['sourdough', 'baguette', 'croissant', 'cinnamon roll', 'fruit tart']),
        rough: .85}), -3.4, 2.9, -7.05)
      // Glass display case in front of the counter, two shelves of bakes.
      F(group, 5.6, .82, 1.05, 0x5a3a24, -3.6, .41, -4.35,
        {rough: .7, collide: [5.7, 1.35, 1.15], tag: 'prop'})
      F(detail, 5.6, .58, 1.0, glassMat, -3.6, 1.12, -4.35)
      F(detail, 5.7, .07, 1.1, 0xc9a227, -3.6, 1.44, -4.35, {rough: .35, metal: .65})
      for (let i = 0; i < 6; i++) {
        loaf(-6.0 + i * .95, .98, -4.5, .9, [0xd9a05b, 0xb56847, 0xe8c98a][i % 3])
        loaf(-6.0 + i * .95, 1.24, -4.18, .72, [0xe8c98a, 0xd9a05b, 0xc47b4a][i % 3])
      }
      // Tiered cake stand + till on the counter.
      F(detail, .09, .5, .09, 0xc9a227, 1.6, 1.4, -5.9, {geo: GEO.cyl, metal: .7})
      F(detail, 1.05, .06, 1.05, 0xf4efe2, 1.6, 1.18, -5.9, {geo: GEO.cyl, rough: .35})
      F(detail, .78, .34, .78, 0xf2b8c6, 1.6, 1.38, -5.9, {geo: GEO.cyl, rough: .8})
      F(detail, .8, .06, .8, 0xf4efe2, 1.6, 1.62, -5.9, {geo: GEO.cyl, rough: .35})
      F(detail, .52, .28, .52, 0xfff6e8, 1.6, 1.79, -5.9, {geo: GEO.cyl, rough: .8})
      F(detail, .62, .5, .55, 0x2b2f36, -5.9, 1.4, -6.0, {rough: .45, metal: .4})
      F(detail, .5, .34, .05, material(0x0a1f14, {emissive: 0x14532d, rough: .3}),
        -5.9, 1.72, -5.78, {rx: -.3})
      // Bread shelves along the north-east wall.
      F(group, 5.4, 2.6, .5, 0x6b4a35, 4.6, 1.3, -6.95,
        {rough: .8, collide: [5.5, 2.6, .6], tag: 'prop'})
      for (let shelfRow = 0; shelfRow < 3; shelfRow++) {
        F(detail, 5.1, .07, .62, 0x8a6a44, 4.6, .62 + shelfRow * .78, -6.82)
        for (let i = 0; i < 6; i++)
          loaf(2.35 + i * .9, .82 + shelfRow * .78, -6.82, .95,
            [0xd9a05b, 0xc47b4a, 0xe8c98a, 0xa8663a][(i + shelfRow) % 4])
      }
      // Deck oven on the east wall: steel body, glowing window, flue.
      F(group, 1.7, 2.5, 3.6, 0x9aa3ad, 8.0, 1.25, -5.0,
        {rough: .38, metal: .65, collide: [1.8, 2.5, 3.7], tag: 'prop'})
      for (const dz of [-5.85, -4.15]) {
        F(detail, .08, .72, 1.35, material(0x2a1408, {emissive: 0xcc5510, rough: .6}),
          7.12, 1.55, dz)
        F(detail, .07, .09, 1.3, darkMetal, 7.1, 2.05, dz)
        for (let i = 0; i < 3; i++)
          F(detail, .13, .13, .13, 0x22262e, 7.12, .82, dz - .45 + i * .45, {geo: GEO.cyl, rz: Math.PI / 2})
      }
      F(detail, .42, 1.9, .42, 0x8b939c, 8.35, 3.4, -5.0, {geo: GEO.cyl, metal: .6, rough: .4})
      // Flour sacks + crates by the oven and west wall.
      for (const [dx, dz] of [[6.7, -1.9], [7.55, -1.75], [7.1, -1.05]])
        F(detail, .78, .62, .58, 0xe8ddc8, dx, .31, dz, {geo: GEO.sphere, rough: .96})
      for (let i = 0; i < 3; i++)
        F(group, 1.25, .52, .9, 0x8a6a44, -8.6, .27 + i * .54, -5.6,
          {rough: .9, collide: i ? undefined : [1.3, 1.65, .95], tag: 'prop'})
      // Cafe tables south, clear of the door swing.
      for (const [dx, dz] of [[-6.2, .8], [-2.2, 1.8], [2.2, .9], [-4.2, 4.9], [-1.5, 5.2]]) {
        F(group, 1.55, .09, 1.55, 0xf2e6d2, dx, .76, dz,
          {geo: GEO.cyl, rough: .5, collide: [1.45, .85, 1.45], tag: 'prop'})
        F(detail, .12, .72, .12, 0x6b4a35, dx, .38, dz, {geo: GEO.cyl})
        chair(dx - 1.2, dz, Math.PI / 2, 0x7a5a3d)
        chair(dx + 1.2, dz, -Math.PI / 2, 0x7a5a3d)
        loaf(dx + .28, .9, dz + .18, .55)
        F(detail, .16, .13, .16, 0xffffff, dx - .3, .87, dz - .2, {geo: GEO.cyl})
      }
      plant(8.35, 1.6, 1.1); art(-8.95, 2.2, Math.PI / 2, 3, 1.8, 1.25)
      pendant(-4.5, -4.4); pendant(-1.2, -4.4); pendant(2.1, -4.4); pendant(-2, 2.6)
    } else if (type === 'Clinic') {
      const cross = (dx, dy, dz, s = 1, ry = 0) => {
        const g = new T.Group()
        g.position.set(cx + dx, baseY + dy, cz + dz); g.rotation.y = ry
        detail.add(g)
        const red = material(0xd92323, {rough: .5})
        box(g, .3 * s, .95 * s, .07, red, 0, 0, 0)
        box(g, .95 * s, .3 * s, .07, red, 0, 0, 0)
      }
      rug(-5.6, 1.2, 4.6, 6.4, '#cfe4e0', '#0e7490')
      // Reception desk north-west with cross, monitor and papers.
      counter(-4.6, -5.9, 6.2, 0x155e63)
      cross(-4.6, .62, -5.28, .8)
      F(detail, 1.15, .72, .06, material(0x0a1420, {rough: .25, emissive: 0x14324a}),
        -6.2, 1.58, -6.05, {rx: -.08})
      F(detail, .95, .04, .34, 0x22262e, -6.2, 1.18, -5.75)
      F(detail, .7, .03, .5, 0xf4f7f5, -3.6, 1.17, -5.8, {ry: .25})
      F(detail, .55, .1, .4, 0x9c3d38, -2.7, 1.2, -6.0, {ry: -.15})
      chair(-6.2, -4.75, Math.PI, 0x155e63)
      F(detail, 4.8, .85, .14, material(0xffffff, {
        map: signTex('clinic · reception', '#0e3a42', '#a5f3fc'), rough: .6}),
        -4.6, 3.15, -7.05)
      cross(1.8, 3.0, -7.08, 1.15)
      // Linked waiting chairs along the west wall.
      F(detail, .14, .12, 5.6, darkMetal, -8.55, .42, .6)
      for (let i = 0; i < 5; i++) {
        const dz = -1.7 + i * 1.15
        F(group, .62, .09, .95, i % 2 ? 0x2a9db8 : 0x1d7a94, -8.45, .52, dz,
          {rough: .7, collide: [.7, .95, 1.0], tag: 'prop'})
        F(detail, .09, .78, .95, i % 2 ? 0x2a9db8 : 0x1d7a94, -8.78, .95, dz, {rough: .7})
        F(detail, .09, .48, .09, darkMetal, -8.3, .24, dz - .38, {geo: GEO.cyl})
        F(detail, .09, .48, .09, darkMetal, -8.3, .24, dz + .38, {geo: GEO.cyl})
      }
      table(-4.9, 4.4, 1.5, 1.0, 0xd8e2e0); booksOn(-5.1, .83, 4.4, 3)
      plant(-5.5, 6.5, 1.15)
      // Exam bed north-east: frame, mattress, paper sheet, raised head.
      F(group, 1.25, .55, 3.5, 0xb9c0c6, 5.4, .45, -4.7,
        {rough: .4, metal: .5, collide: [1.35, 1.05, 3.6], tag: 'prop'})
      F(detail, 1.15, .22, 3.35, 0x7fb3c8, 5.4, .84, -4.7, {rough: .85})
      F(detail, 1.0, .05, 2.3, 0xf7fafc, 5.4, .98, -4.25, {rough: .95})
      F(detail, 1.1, .18, 1.05, 0x9cc8da, 5.4, 1.08, -6.05, {rx: -.42, rough: .85})
      F(detail, .78, .2, .5, 0xf4f7f5, 5.4, 1.16, -6.15, {rx: -.42, rough: .95})
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        F(detail, .09, .45, .09, darkMetal, 5.4 + sx * .5, .22, -4.7 + sz * 1.55,
          {geo: GEO.cyl})
      // Privacy curtain on a rail, pleated panels south of the bed.
      F(detail, 4.6, .06, .06, darkMetal, 5.2, 2.72, -2.55, {geo: GEO.cyl, rz: Math.PI / 2})
      for (let i = 0; i < 9; i++)
        F(detail, .5, 2.25, .07, i % 2 ? 0x2a9db8 : 0x35b6cc,
          3.15 + i * .52, 1.55, -2.55 + (i % 2 ? .09 : -.09), {rough: .94})
      // Vitals monitor + IV stand beside the bed.
      F(detail, .08, 1.35, .08, darkMetal, 3.9, .68, -5.9, {geo: GEO.cyl})
      F(detail, .55, .07, .55, darkMetal, 3.9, .04, -5.9, {geo: GEO.cyl})
      F(detail, 1.05, .78, .09, 0x141a22, 3.9, 1.72, -5.9, {rough: .35})
      F(detail, .92, .64, .04, material(0xffffff, {map: vitalsTex(), emissive: 0xaaaaaa,
        rough: .4}), 3.9, 1.72, -5.84)
      F(detail, .06, 2.05, .06, 0xb9c0c6, 6.75, 1.03, -6.1, {geo: GEO.cyl, metal: .6})
      F(detail, .62, .06, .06, 0xb9c0c6, 6.75, 2.08, -6.1, {geo: GEO.cyl, rz: Math.PI / 2})
      F(detail, .26, .42, .1, material(0xdff2ee, {opacity: .75, rough: .3}), 6.48, 1.82, -6.1)
      // Supply cabinets + sink counter south-east (clear of the stairs).
      F(group, 3.6, 2.3, .55, 0xe4ecea, 2.2, 1.15, -6.95,
        {rough: .55, collide: [3.7, 2.3, .65], tag: 'prop'})
      for (let i = 0; i < 3; i++) {
        F(detail, 1.05, 1.9, .05, 0xcfe0dc, 1.05 + i * 1.18, 1.2, -6.65)
        F(detail, .2, .05, .06, darkMetal, 1.42 + i * 1.18, 1.2, -6.6)
      }
      cross(2.2, 2.62, -6.62, .55)
      counter(4.9, 6.55, 3.6, 0xd8e2e0)
      F(detail, 1.0, .1, .7, 0x9aa3ad, 4.3, 1.12, 6.55, {rough: .3, metal: .6})
      F(detail, .07, .5, .07, 0xb9c0c6, 4.3, 1.4, 6.85, {geo: GEO.cyl, metal: .7})
      F(detail, .07, .07, .42, 0xb9c0c6, 4.3, 1.64, 6.68, {geo: GEO.cyl, rx: Math.PI / 2})
      // Wheelchair by the door, scale, posters, clock.
      const wheel = (dx, dz) => {
        F(detail, .72, .72, .72, 0x2b2f36, dx, .37, dz,
          {geo: GEO.torus, ry: Math.PI / 2, rough: .5, metal: .4})
        F(detail, .1, .1, .12, 0xb9c0c6, dx, .37, dz, {geo: GEO.cyl, rx: Math.PI / 2})
      }
      F(group, .68, .09, .62, 0x243b4a, -3.4, .55, 5.9,
        {rough: .85, collide: [.85, 1.05, .95], tag: 'prop'})
      F(detail, .68, .72, .09, 0x243b4a, -3.4, .95, 6.22, {rough: .85})
      wheel(-3.78, 6.05); wheel(-3.02, 6.05)
      for (const sx of [-1, 1]) {
        F(detail, .07, .07, .55, darkMetal, -3.4 + sx * .36, .78, 5.95)
        F(detail, .16, .16, .16, 0x2b2f36, -3.4 + sx * .3, .09, 5.45, {geo: GEO.sphere})
        F(detail, .3, .05, .22, darkMetal, -3.4 + sx * .18, .14, 5.35)
      }
      F(detail, .62, .09, .5, 0xd8e2e0, 7.9, .06, .9, {rough: .5, metal: .3})
      F(detail, .09, 1.5, .09, 0xb9c0c6, 7.9, .82, 1.12, {geo: GEO.cyl, metal: .6})
      F(detail, .72, .3, .14, 0xe4ecea, 7.9, 1.68, 1.12, {rough: .5})
      art(-8.95, -4.6, Math.PI / 2, 1, 1.6, 1.15)
      F(detail, 1.05, 1.05, .1, 0xf4f7f5, -.6, 3.05, -7.08, {geo: GEO.cyl, rx: Math.PI / 2})
      F(detail, .06, .42, .05, 0x141a22, -.6, 3.18, -7.0)
      F(detail, .34, .06, .05, 0x141a22, -.46, 3.05, -7.0)
      pendant(-4.6, -3.2); pendant(2.5, .6); pendant(-5.4, 3.4)
    } else if (type === 'Arcade') {
      const cabinet = (dx, dz, ry, i) => {
        const g = new T.Group()
        g.position.set(cx + dx, baseY, cz + dz); g.rotation.y = ry
        group.add(g)
        const body = [0x2a1a4a, 0x4a1030, 0x0f2f4a, 0x3a2408][i % 4]
        box(g, 1.08, 1.92, .88, body, 0, .96, 0, {rough: .55})
        box(g, .92, .78, .07, material(0xffffff, {map: screenTex(i),
          emissive: 0xaaaaaa, rough: .35}), 0, 1.38, .42, {rx: -.16})
        box(g, 1.0, .3, .08, material([0xe879f9, 0x22d3ee, 0xfacc15, 0x4ade80][i % 4],
          {emissive: [0x86198f, 0x155e75, 0x854d0e, 0x14532d][i % 4], rough: .5}),
          0, 1.94, .4)
        box(g, 1.0, .09, .42, 0x14101f, 0, .88, .52, {rx: .28, rough: .6})
        box(g, .05, .3, .05, darkMetal, -.28, 1.05, .58, {rz: .18})
        box(g, .13, .13, .13, 0xe01b2f, -.33, 1.22, .58, {geo: GEO.sphere, rough: .35})
        for (let b = 0; b < 3; b++)
          box(g, .11, .06, .11, [0xfacc15, 0x22d3ee, 0xf472b6][b],
            .08 + b * .2, .97, .6, {geo: GEO.cyl, rough: .4})
        box(g, .5, .62, .05, 0x1c1826, 0, .42, .45, {rough: .5, metal: .3})
        box(g, .07, .16, .04, 0xc9a227, -.13, .5, .48, {metal: .7, rough: .35})
        box(g, .07, .16, .04, 0xc9a227, .13, .5, .48, {metal: .7, rough: .35})
        const swap = Math.abs(Math.sin(ry)) > .5
        solid(cx + dx, baseY + .96, cz + dz, swap ? 1.0 : 1.18, 1.95,
          swap ? 1.18 : 1.0, 'prop')
      }
      // North row facing in, west row, centre back-to-back pair row.
      for (let i = 0; i < 5; i++) cabinet(-6.6 + i * 1.72, -6.75, 0, i)
      for (let i = 0; i < 3; i++) cabinet(-8.75, -2.6 + i * 1.85, Math.PI / 2, i + 5)
      for (let i = 0; i < 3; i++) {
        cabinet(-3.4 + i * 1.72, -.4, 0, i + 8)
        cabinet(-3.4 + i * 1.72, -1.55, Math.PI, i + 11)
      }
      for (const dx of [-3.4, -1.68, .04])
        F(detail, .55, .62, .55, 0x4a1030, dx, .31, .75, {geo: GEO.cyl, rough: .8})
      F(detail, 6.8, 1.35, .16, material(0xffffff, {map: neonTex('PLAY!', '#22d3ee'),
        emissive: 0xdddddd, rough: .5}), -3.2, 3.35, -7.05)
      // Pinball east: slanted glass playfield + backbox.
      F(group, 1.15, .72, 2.3, 0x2a1a4a, 5.7, .62, -4.6,
        {rough: .55, collide: [1.25, 1.15, 2.4], tag: 'prop'})
      F(detail, 1.02, .08, 2.05, material(0xffffff, {map: screenTex(2),
        emissive: 0x999999, rough: .3}), 5.7, 1.06, -4.6, {rx: .1})
      F(detail, 1.08, .06, 2.1, glassMat, 5.7, 1.16, -4.6, {rx: .1})
      F(group, 1.15, 1.05, .28, 0x1c1030, 5.7, 1.62, -5.85, {rough: .55})
      F(detail, .95, .82, .05, material(0xffffff, {map: screenTex(1),
        emissive: 0xaaaaaa, rough: .4}), 5.7, 1.64, -5.69)
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        F(detail, .08, .62, .08, darkMetal, 5.7 + sx * .46, .31, -4.6 + sz * .98,
          {geo: GEO.cyl})
      // Claw machine south-east: glass tank of plush, gantry + claw.
      F(group, 1.7, .85, 1.35, 0xc026d3, 5.1, .43, 4.9,
        {rough: .5, collide: [1.8, 2.3, 1.45], tag: 'prop'})
      F(detail, 1.6, 1.25, 1.25, glassMat, 5.1, 1.52, 4.9)
      F(detail, 1.78, .22, 1.43, 0x86198f, 5.1, 2.26, 4.9, {rough: .5})
      F(detail, 1.5, .3, .07, material(0xfacc15, {emissive: 0x854d0e, rough: .5}),
        5.1, 2.26, 5.62)
      for (let i = 0; i < 14; i++)
        F(detail, .34, .34, .34, [0xf472b6, 0x22d3ee, 0xfacc15, 0x4ade80, 0xa78bfa][i % 5],
          4.55 + (i % 4) * .38, 1.02 + Math.floor(i / 8) * .3, 4.55 + (i % 3) * .36,
          {geo: GEO.sphere, rough: .95})
      F(detail, 1.4, .07, .07, darkMetal, 5.1, 2.08, 4.9)
      F(detail, .07, .34, .07, darkMetal, 4.85, 1.9, 4.9, {geo: GEO.cyl})
      for (let i = 0; i < 3; i++)
        F(detail, .05, .3, .05, 0xb9c0c6, 4.85 + (i - 1) * .13, 1.62, 4.9,
          {rz: (i - 1) * .5, metal: .7})
      F(detail, .62, .4, .06, 0x1c1826, 4.75, .48, 5.6)
      F(detail, .13, .13, .13, 0xe01b2f, 5.55, .98, 5.62, {geo: GEO.sphere, rough: .35})
      // Air-hockey table centre-south + token machine + prize shelf.
      F(group, 3.4, .78, 1.9, 0x1d4ed8, -2.6, .48, 4.3,
        {rough: .55, collide: [3.5, 1.0, 2.0], tag: 'prop'})
      F(detail, 3.15, .07, 1.65, 0xf4f7f5, -2.6, .9, 4.3, {rough: .3})
      F(detail, .07, .03, 1.65, 0xe01b2f, -2.6, .95, 4.3)
      F(detail, .85, .04, .85, 0x38bdf8, -2.6, .95, 4.3, {geo: GEO.cyl, rough: .5})
      for (const dx of [-3.9, -1.3])
        F(detail, .34, .12, .34, 0xe01b2f, dx, .99, 4.3, {geo: GEO.cyl, rough: .45})
      F(group, .95, 1.9, .6, 0x854d0e, 2.9, .95, 6.75,
        {rough: .5, metal: .35, collide: [1.05, 1.9, .7], tag: 'prop'})
      F(detail, .7, .5, .06, material(0xfacc15, {emissive: 0x854d0e, rough: .5}),
        2.9, 1.55, 6.43)
      shelf(3.4, -6.9, 0, 3.6)
      for (let i = 0; i < 5; i++)
        F(detail, .42, .42, .42, [0xf472b6, 0x4ade80, 0x22d3ee, 0xfacc15, 0xa78bfa][i],
          2.1 + i * .68, 2.95, -6.78, {geo: GEO.sphere, rough: .95})
      plant(8.35, 1.8, 1.0)
      pendant(-3.2, 2.2); pendant(2.8, -2.6)
    } else if (type === 'Hotel') {
      const brass = material(0xc9a227, {rough: .32, metal: .75})
      const darkWood = material(0x3b2a1c, {rough: .55})
      rug(0, .6, 10.5, 7.6, '#6d1420', '#c9a227')
      // Reception desk + key rack + clock + sign on the north wall.
      counter(-.6, -6.0, 9.6, 0x3b2a1c)
      F(detail, 9.7, .12, .1, brass, -.6, .98, -5.4)
      F(detail, .3, .14, .3, brass, -2.6, 1.22, -5.85, {geo: GEO.sphere})
      F(detail, .8, .06, .58, 0x6d1420, -.4, 1.18, -5.9, {ry: .18, rough: .8})
      for (const dx of [-4.4, 3.2]) {
        F(detail, .07, .5, .07, brass, dx, 1.4, -6.1, {geo: GEO.cyl})
        F(detail, .48, .3, .48, material(0x2e6b3e, {emissive: 0x1d4d2a, rough: .7}),
          dx, 1.78, -6.1, {geo: GEO.cone})
      }
      F(group, 7.6, 2.0, .18, darkWood, -1.2, 2.35, -7.08,
        {collide: [7.7, 2.0, .3], tag: 'prop'})
      for (let row = 0; row < 4; row++) for (let col = 0; col < 12; col++) {
        const dx = -4.55 + col * .61, dy = 1.68 + row * .44
        F(detail, .34, .3, .05, 0x54382a, dx, dy, -6.96)
        if ((row * 7 + col * 3) % 4) {
          F(detail, .05, .16, .04, brass, dx, dy - .05, -6.92)
          F(detail, .14, .1, .03, 0x6d1420, dx, dy - .18, -6.92)
        }
      }
      F(detail, 1.15, 1.15, .1, 0xf2e6d2, 4.6, 2.9, -7.08, {geo: GEO.cyl, rx: Math.PI / 2})
      F(detail, .07, .45, .05, 0x241a10, 4.6, 3.05, -7.0)
      F(detail, .36, .07, .05, 0x241a10, 4.78, 2.9, -7.0)
      F(detail, 4.6, .62, .14, material(0xffffff, {
        map: signTex('reception', '#3b2d1e', '#f5d67b'), rough: .6}), -.6, 3.72, -7.05)
      // Marble columns with brass collars.
      for (const dx of [-5.6, 5.6]) for (const dz of [-1.6, 2.8]) {
        F(group, .78, H - .5, .78, pbrMaterial('marble', 2, 3, {tint: 0xf2e6d2, rough: .4}),
          dx, (H - .5) / 2, dz, {geo: GEO.cyl, collide: [.85, H - .5, .85], tag: 'prop'})
        F(detail, .95, .22, .95, brass, dx, .14, dz, {geo: GEO.cyl})
        F(detail, .95, .22, .95, brass, dx, H - .72, dz, {geo: GEO.cyl})
      }
      // Lounge west: sofa, armchairs, coffee table, floor lamp.
      sofa(-6.9, .4, Math.PI / 2, 0x5b2333)
      const armchair = (dx, dz, ry) => {
        const g = new T.Group()
        g.position.set(cx + dx, baseY, cz + dz); g.rotation.y = ry
        group.add(g)
        box(g, 1.25, .55, 1.1, 0x3a6b54, 0, .42, 0, {rough: .92})
        box(g, 1.25, .9, .3, 0x3a6b54, 0, .88, -.45, {rough: .92})
        for (const sx of [-1, 1])
          box(g, .3, .4, 1.1, 0x3a6b54, sx * .55, .82, 0, {rough: .92})
        box(g, .8, .16, .85, 0x4a7d64, 0, .76, .05, {rough: .95})
        const swap = Math.abs(Math.sin(ry)) > .5
        solid(cx + dx, baseY + .55, cz + dz, swap ? 1.2 : 1.35, 1.1,
          swap ? 1.35 : 1.2, 'prop')
      }
      armchair(-3.1, -1.5, -Math.PI / 2 + .3)
      armchair(-3.1, 2.3, -Math.PI / 2 - .3)
      table(-5.0, .4, 1.15, 2.3, 0x3b2a1c); booksOn(-5.0, .83, .1, 3)
      floorLamp(-8.35, -2.2); plant(-8.3, 3.6, 1.25)
      // Grand piano east with propped lid, keys and bench.
      F(group, 2.15, .62, 3.1, 0x111114, 5.5, .78, .9,
        {rough: .22, metal: .25, collide: [2.3, 1.15, 3.25], tag: 'prop'})
      F(detail, 2.05, .07, 2.9, 0x1c1c20, 5.95, 1.42, .9, {rz: -.42, rough: .22, metal: .25})
      F(detail, .06, 1.05, .06, darkWood, 6.35, .95, .2, {rz: .5})
      F(detail, 1.75, .09, .42, 0xf7f2e4, 5.5, .92, 2.62, {rough: .4})
      for (let i = 0; i < 14; i++)
        F(detail, .055, .05, .24, 0x111114, 4.78 + i * .115, .98, 2.56)
      for (const [dx, dz] of [[4.7, -.35], [6.3, -.35], [5.5, 2.35]])
        F(detail, .16, .62, .16, 0x111114, dx, .31, dz, {geo: GEO.cyl})
      F(group, 1.5, .14, .5, 0x111114, 5.5, .56, 3.45,
        {rough: .4, collide: [1.55, .65, .55], tag: 'prop'})
      for (const sx of [-1, 1])
        F(detail, .1, .5, .1, 0x111114, 5.5 + sx * .62, .25, 3.45, {geo: GEO.cyl})
      // Luggage cart by the door: brass frame, stacked suitcases.
      F(group, 1.5, .14, .95, 0x6d1420, -4.4, .32, 5.7,
        {rough: .8, collide: [1.6, 1.5, 1.05], tag: 'prop'})
      for (const sx of [-1, 1]) {
        F(detail, .08, 1.85, .08, brass, -4.4 + sx * .68, 1.2, 5.7, {geo: GEO.cyl})
        F(detail, .3, .3, .12, 0x22262e, -4.4 + sx * .6, .16, 5.7,
          {geo: GEO.cyl, rx: Math.PI / 2})
      }
      F(detail, 1.44, 1.44, .08, brass, -4.4, 2.12, 5.7, {geo: GEO.torus})
      const suitcase = (dx, dy, dz, colour, ry = 0) => {
        F(detail, 1.05, .62, .34, colour, dx, dy, dz, {ry, rough: .75})
        F(detail, 1.07, .1, .36, 0x3b2a1c, dx, dy, dz, {ry, rough: .8})
        F(detail, .34, .07, .08, 0x3b2a1c, dx, dy + .36, dz, {ry})
      }
      suitcase(-4.4, .72, 5.7, 0x7a4a2e)
      suitcase(-4.35, 1.36, 5.72, 0x335270, .12)
      suitcase(3.9, .34, -4.6, 0x5b2333, -.2)
      suitcase(3.95, .34, -3.7, 0x2e4a3e, .15)
      // Rope queue in front of reception.
      for (const dx of [-3.4, -.6, 2.2]) {
        F(detail, .09, .95, .09, brass, dx, .48, -3.9, {geo: GEO.cyl})
        F(detail, .17, .17, .17, brass, dx, 1.0, -3.9, {geo: GEO.sphere})
        F(detail, .42, .06, .42, brass, dx, .03, -3.9, {geo: GEO.cyl})
      }
      for (const dx of [-2.0, .8])
        F(detail, 2.75, .07, .07, 0x8a1420, dx, .82, -3.9, {rough: .95})
      // Chandeliers: brass rings of bulbs on chains.
      for (const [dx, dz, r] of [[0, .6, 1.55], [-.6, -4.2, 1.1]]) {
        F(detail, .05, .85, .05, brass, dx, H - .55, dz, {geo: GEO.cyl})
        F(detail, r * 2, r * 2, r * .7, brass, dx, H - 1.05, dz,
          {geo: GEO.torusThin, rx: Math.PI / 2})
        for (let i = 0; i < 10; i++) {
          const a = i / 10 * Math.PI * 2
          F(detail, .14, .2, .14, bulbMat, dx + Math.cos(a) * r * .94, H - .92,
            dz + Math.sin(a) * r * .94, {geo: GEO.sphere})
        }
      }
      // Grandfather clock + concierge desk + palms.
      F(group, .85, 2.9, .5, darkWood, -8.85, 1.45, -4.6,
        {collide: [.95, 2.9, .6], tag: 'prop'})
      F(detail, .62, .62, .06, 0xf2e6d2, -8.85, 2.42, -4.32, {geo: GEO.cyl, rx: Math.PI / 2})
      F(detail, .4, 1.15, .05, glassMat, -8.85, 1.25, -4.32)
      F(detail, .05, .85, .04, brass, -8.85, 1.35, -4.36)
      F(detail, .2, .2, .05, brass, -8.85, .92, -4.36, {geo: GEO.cyl, rx: Math.PI / 2})
      counter(4.9, 6.45, 2.9, 0x3b2a1c)
      F(detail, 1.9, .5, .12, material(0xffffff, {
        map: signTex('concierge', '#3b2d1e', '#f5d67b'), rough: .6}), 4.9, 2.35, 6.95)
      plant(8.35, 5.9, 1.3); plant(-5.5, 6.4, 1.15)
      art(8.95, -3.4, -Math.PI / 2, 0, 2.0, 1.4)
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
      F(detail, .07, 1.1, .07, darkMetal, 3.6, H - .7, 5.6, {geo: GEO.cyl})
      F(detail, .62, 1.5, .62, 0x7a2e35, 3.6, H - 2.0, 5.6, {geo: GEO.cyl, rough: .85})
      plant(8.4, 6.4); pendant(-3, .5); pendant(3.5, .5)
    }
    // Ceiling lights + interior point light (distance-gated in step).
    for (const dx of [-W / 4, W / 4])
      Dt(2.6, .09, 1.1, material(0xfff2c4, {emissive: 0xccaa55}), cx + dx, floorY + H - .22, cz)
    // Light places, not lights: a fixed pool (below) serves the
    // nearest buildings. Per-building lights toggled visible changed
    // NUM_POINT_LIGHTS and recompiled every lit material = freeze.
    const light = {x: cx, y: floorY + H - .8, z: cz, dist: 36, decay: 1.6}

    // ---- explorable ground floor: lobby + themed room + stairs/lift --
    const street = choosePavilionSpot(found, roof, pavilionSpots)
    pavilionSpots.push(street)
    const sx = street.x, sz = street.z
    const S = (w, h, d, c, x, y, z, o) => box(streetGroup, w, h, d, c, x, y, z, o)
    const SD = (w, h, d, c, x, y, z, o) => box(streetDetail, w, h, d, c, x, y, z, o)
    const GW = GROUND_FLOOR.w, GD = GROUND_FLOOR.d, GH = GROUND_FLOOR.h
    S(GW + .4, .22, GD + .4, stone, sx, .11, sz, {collide: [GW + .4, .22, GD + .4]})
    S(GW - .5, .07, GD - .5, floorMat, sx, .25, sz)
    SD(3.4, .035, 2.2, material(trim, {rough:.96}), sx + .8, .31, sz + 1.15) // lobby rug
    S(.35, GH, GD - .4, brickSide, sx - GW/2 + .18, GH/2, sz, {collide:true}) // west/host wall
    for (const side of [-1,1])
      S(GW, GH, .35, brick, sx, GH/2, sz + side*(GD/2-.18), {collide:true})
    S(GW + .3, .35, GD + .3, roofMat, sx, GH + .16, sz, {collide:true})
    S(GW + .5, .24, GD + .5, trimMat, sx, GH - .08, sz)
    // East glazed facade, door gap z +.5..+2.1 (entry.streetDoor).
    S(.3, .75, 5.6, brickSide, sx + GW/2, .55, sz - 2.3, {collide:true})
    S(.3, .75, 2.5, brickSide, sx + GW/2, .55, sz + 3.35, {collide:true})
    S(.3, .85, GD - .4, brickSide, sx + GW/2, GH - .42, sz, {collide:true})
    const frontGlass = (z0,z1) => {
      const w=z1-z0
      S(.1,2.15,w,glassMat,sx+GW/2,2.0,sz+(z0+z1)/2,{collide:[.16,2.15,w],tag:'building'})
      const n=Math.max(1,Math.round(w/1.15))
      for(let i=0;i<=n;i++) SD(.2,2.3,.12,darkMetal,sx+GW/2,2.0,sz+z0+w*i/n)
    }
    frontGlass(-GD/2+.2,.5); frontGlass(2.1,GD/2-.2)
    for(const dz of [.5,2.1]) SD(.22,3.2,.18,darkMetal,sx+GW/2,1.75,sz+dz)
    SD(1.8,.13,6.4,trimMat,sx+GW/2+.65,3.05,sz+.4,{rz:-.28,rough:.85})
    const shopSign=mesh(GEO.plane,6.8,.68,1,material(0xffffff,{
      map:signTex(type+' · ground floor','#14181f',accentCss[index]),rough:.6}),
      sx+GW/2+.28,GH-.08,sz,{ry:Math.PI/2})
    streetDetail.add(shopSign)
    for(const dz of [-3.8,3.8]){SD(.15,.34,.15,darkMetal,sx+GW/2+.25,2.85,sz+dz);SD(.1,.18,.1,bulbMat,sx+GW/2+.25,2.8,sz+dz)}
    // Partition to the themed north room, with a clear doorway at x +.8.
    const pz=sz+GROUND_FLOOR.partitionZ
    S(3.3,GH,.28,material(0xe8ddca,{map:plasterTex(plasterTints[index]),rough:.94}),sx-1.85,GH/2,pz,{collide:true})
    S(1.7,GH,.28,material(0xe8ddca,{map:plasterTex(plasterTints[index]),rough:.94}),sx+2.75,GH/2,pz,{collide:true})
    S(2.1,.75,.3,trimMat,sx+.85,GH-.38,pz)
    const roomSign=mesh(GEO.plane,2.6,.48,1,material(0xffffff,{
      map:signTex(type,'#1a1e28',accentCss[index]),rough:.65}),sx+.8,3.25,pz+.17)
    streetDetail.add(roomSign)
    // Lobby reception, seating, directory and plants (paths kept clear).
    S(1.05,1.08,2.7,0x4a4238,sx-2.35,.82,sz+.25,{collide:[1.1,1.12,2.75],tag:'prop'})
    SD(1.25,.08,2.9,material(0xffffff,{map:marbleTex(),rough:.3}),sx-2.35,1.4,sz+.25)
    SD(.08,.62,1.15,material(0x101820,{emissive:trim,rough:.35}),sx-1.78,1.78,sz+.25)
    const directory=mesh(GEO.plane,1.35,1.8,1,material(0xffffff,{
      map:menuTex(type.toUpperCase(),['GROUND FLOOR','LOBBY','STAIRS →','LIFT ↑','UPPER FLOOR']),rough:.7}),
      sx-3.28,2.05,sz-.75,{ry:Math.PI/2})
    streetDetail.add(directory)
    for(const dz of [-.15,1.05]){
      S(.78,.48,.78,trimMat,sx+2.45,.52,sz+dz,{collide:[.82,.55,.82],tag:'prop'})
      SD(.78,.72,.16,trimMat,sx+2.82,.95,sz+dz)
    }
    SD(1.15,.07,1.15,0xe8e0d0,sx+1.55,1.0,sz+.45,{geo:GEO.cyl,rough:.45})
    SD(.12,.72,.12,darkMetal,sx+1.55,.62,sz+.45,{geo:GEO.cyl})
    for(const [dx,dz] of [[3.0,-.75],[-3.0,-.95],[3.0,2.75]]){
      SD(.52,.58,.52,0x9a5a40,sx+dx,.57,sz+dz,{geo:GEO.cyl,rough:.9})
      SD(.72,.82,.72,0x2e6b3e,sx+dx-.08,1.35,sz+dz,{geo:GEO.sphere,rough:.96})
    }
    const poster=mesh(GEO.plane,1.9,1.35,1,material(0xffffff,{map:artTex(index+1),rough:.85}),
      sx-1.1,2.35,sz+GD/2-.38,{ry:Math.PI})
    streetDetail.add(poster)
    // Stairs along the south wall to a landing at the lift doors.
    const stair=GROUND_FLOOR.stairs
    for(let i=0;i<stair.steps;i++){
      const x=stair.x0+(stair.x1-stair.x0)*i/(stair.steps-1), top=.32+i*.27
      S(.62,top,1.12,i%2?0x8a6a4c:0x75563e,sx+x,top/2+.22,sz+stair.z,
        {collide:[.66,top,1.16],tag:'building'})
    }
    S(1.35,.28,1.25,stone,sx-2.65,2.62,sz+stair.z,{collide:[1.4,.32,1.3],tag:'building'})
    for(let i=0;i<6;i++) SD(.07,1.0,.07,darkMetal,sx+2.45-i*.95,1.05+i*.43,sz+stair.z-.62,{geo:GEO.cyl})
    SD(5.6,.08,.08,darkMetal,sx+.15,2.55,sz+stair.z-.62,{rz:.42})
    // Lift core on the west wall: doors, indicator, call panel.
    S(.18,3.15,1.75,darkMetal,sx-GW/2+.42,1.82,sz+GROUND_FLOOR.lift.dz,{collide:[.22,3.2,1.8],tag:'building'})
    for(const side of [-1,1]) SD(.08,2.75,.78,material(0x9aa3ad,{rough:.32,metal:.65}),
      sx-GW/2+.55,1.65,sz+GROUND_FLOOR.lift.dz+side*.42)
    SD(.1,.34,1.15,material(0x101418,{emissive:trim}),sx-GW/2+.58,3.42,sz+GROUND_FLOOR.lift.dz)
    SD(.12,.55,.34,darkMetal,sx-GW/2+.58,1.55,sz+GROUND_FLOOR.lift.dz+1.12)
    SD(.05,.16,.16,bulbMat,sx-GW/2+.66,1.68,sz+GROUND_FLOOR.lift.dz+1.12)
    const liftSign=mesh(GEO.plane,2.2,.5,1,material(0xffffff,{
      map:signTex('LIFT ↑','#14181f',accentCss[index]),rough:.6}),
      sx-GW/2+.62,3.78,sz+GROUND_FLOOR.lift.dz,{ry:Math.PI/2})
    streetDetail.add(liftSign)
    // Themed north room. Furniture is grouped by use; every type gets a
    // distinct, walkable ground-floor room rather than a lift cupboard.
    const gTable=(dx,dz,c=0x8a6a4c)=>{S(1.25,.1,1.0,c,sx+dx,1.02,sz+dz,{collide:[1.3,.72,1.05],tag:'prop'});
      for(const ox of [-.48,.48])for(const oz of [-.36,.36])SD(.09,.72,.09,darkMetal,sx+dx+ox,.62,sz+dz+oz)}
    const gChair=(dx,dz,c=trimMat)=>{S(.58,.48,.58,c,sx+dx,.52,sz+dz,{collide:[.62,.55,.62],tag:'prop'});SD(.58,.68,.14,c,sx+dx,.98,sz+dz-.28)}
    const gShelf=(dx,dz)=>{S(2.4,2.55,.42,0x4a3626,sx+dx,1.55,sz+dz,{collide:[2.45,2.6,.48],tag:'prop'});
      SD(2.25,2.3,.06,material(0xffffff,{map:booksTex(),rough:.92}),sx+dx,1.55,sz+dz+.25)}
    if(type==='Cafe'||type==='Bakery'){
      S(1.0,1.08,3.4,0x5a4030,sx-2.55,.82,sz-3.0,{collide:[1.05,1.12,3.45],tag:'prop'})
      SD(1.18,.08,3.55,material(0xffffff,{map:marbleTex(),rough:.3}),sx-2.55,1.4,sz-3.0)
      gTable(.4,-3.2);gChair(.4,-2.25);gChair(.4,-4.05);gTable(2.35,-2.55);gChair(2.35,-3.45)
      const menu=mesh(GEO.plane,2.5,1.25,1,material(0xffffff,{map:menuTex(type.toUpperCase()),rough:.75}),
        sx-3.28,2.65,sz-3.0,{ry:Math.PI/2});streetDetail.add(menu)
    }else if(type==='Library'){gShelf(-1.9,-4.25);gShelf(.75,-4.25);gTable(-.7,-2.75,0x6b4a35);gChair(-.7,-1.95);gTable(2.25,-2.8,0x6b4a35);gChair(2.25,-3.65)}
    else if(type==='Gym'){
      SD(3.8,.06,2.2,material(0x334155,{rough:.95}),sx+.4,.32,sz-3.15)
      for(const dx of [-2.35,-.75,.85,2.45]){S(.95,.55,1.65,0x22262e,sx+dx,.55,sz-3.85,{collide:[1,0.62,1.7],tag:'prop'});SD(.12,1.25,.12,darkMetal,sx+dx,1.35,sz-4.35,{geo:GEO.cyl})}
      for(let i=0;i<5;i++)SD(.42,.42,.42,i%2?trimMat:darkMetal,sx-2.7+i*.55,.5,sz-2.05,{geo:GEO.sphere})
    }else if(type==='Clinic'){
      for(let i=0;i<4;i++)gChair(-2.45+i*1.05,-4.0,material(0xdceeea,{rough:.7}))
      gTable(1.9,-2.65,0xdceeea);gChair(1.9,-3.5,material(0xdceeea,{rough:.7}))
      SD(.22,1.25,.12,material(0xffffff,{emissive:0x22c55e}),sx-3.28,2.65,sz-2.5)
      SD(.85,.22,.12,material(0xffffff,{emissive:0x22c55e}),sx-3.28,2.65,sz-2.5)
    }else if(type==='Arcade'){
      for(let i=0;i<4;i++){const dx=-2.55+i*1.55;S(.92,1.85,.72,0x1c1c2c,sx+dx,1.2,sz-4.05,{collide:[.96,1.9,.76],tag:'prop'});
        SD(.72,.82,.05,material(0xffffff,{map:screenTex(i),emissive:0x666666,rough:.35}),sx+dx,1.62,sz-3.66)}
      gTable(1.8,-2.45,0x2a1c44);gChair(.75,-2.45);gChair(2.85,-2.45)
    }else if(type==='Office'){
      for(const dx of [-1.85,.25,2.35]){gTable(dx,-3.45,0x6b7280);SD(.85,.55,.06,material(0x101820,{emissive:trim}),sx+dx,1.42,sz-3.72);gChair(dx,-2.55)}
      gShelf(-2.65,-4.25)
    }else{ // Apartment / Penthouse / Hotel lounge
      S(2.7,.62,1.05,trimMat,sx-.7,.58,sz-3.85,{collide:[2.75,.7,1.1],tag:'prop'})
      SD(2.7,.85,.18,trimMat,sx-.7,1.12,sz-4.28)
      gTable(-.7,-2.65,0x4a3626);gChair(1.55,-3.25);gChair(2.55,-2.35)
      gShelf(-2.75,-4.25)
    }
    for(const dz of [-3.4,-.2,2.6]){
      SD(.035,.72,.035,darkMetal,sx+.2,GH-.45,sz+dz,{geo:GEO.cyl})
      SD(.52,.34,.52,trimMat,sx+.2,GH-.95,sz+dz,{geo:GEO.cone,rough:.45,metal:.3})
      SD(.16,.16,.16,bulbMat,sx+.2,GH-1.12,sz+dz,{geo:GEO.sphere})
    }
    const kioskSign=label(type+' · ground',accentCss[index])
    kioskSign.scale.set(16,4,1);kioskSign.position.set(sx,7.0,sz);streetGroup.add(kioskSign)
    const shopLight={x:sx,y:3.35,z:sz,dist:24,decay:1.7}

    // ---- entry markers: glowing door/hatch/lift frames -------------
    // Separate unmerged groups, distance-culled in step (only the
    // nearest building's markers ever draw). Basic material, shared
    // geometry: no lights, no per-frame allocation.
    const entry = entryPoints({cx, cz, floorY, W, D, H,
      pavilion: street, lift})
    const guideMat = new T.MeshBasicMaterial({color: trim, transparent: true,
      opacity: .92, depthWrite: false})
    const roofGuide = new T.Group(), streetGuide = new T.Group()
    const chevrons = []
    const gbox = (parent, w, h, d, x, y, z) => {
      const m = mesh(GEO.box, w, h, d, guideMat, x, y, z)
      m.renderOrder = 9
      parent.add(m)
      return m
    }
    const chevron = (parent, x, y, z) => {
      const m = mesh(GEO.cone, .95, 1.15, .95, guideMat, x, y, z, {rx: Math.PI})
      m.renderOrder = 9
      parent.add(m)
      chevrons.push({mesh: m, y})
      return m
    }
    const guideLabel = (parent, text, x, y, z, w = 7) => {
      const sprite = label(text, accentCss[index])
      sprite.scale.set(w, w / 4, 1)
      sprite.position.set(x, y, z)
      sprite.material.depthTest = false
      sprite.renderOrder = 11
      parent.add(sprite)
      return sprite
    }
    // Rooftop door frame (visible from the deck and from inside).
    for (const side of [-1, 1])
      gbox(roofGuide, .18, 3.2, .8, cx + side * 1.35, floorY + 1.6, cz + D / 2)
    gbox(roofGuide, 2.9, .2, .8, cx, floorY + 3.3, cz + D / 2)
    chevron(roofGuide, cx, floorY + 4.7, cz + D / 2 + 1.3)
    guideLabel(roofGuide, 'ENTER', cx, floorY + 5.9, cz + D / 2 + 1.3)
    // Hatch rim glow + chevron over the gap.
    const hx = entry.hatch.x, hz = entry.hatch.z
    gbox(roofGuide, hatchW, .16, .16, hx, floorY + H + .24, cz + D / 2 - hatchD)
    gbox(roofGuide, hatchW, .16, .16, hx, floorY + H + .24, cz + D / 2)
    gbox(roofGuide, .16, .16, hatchD, cx + W / 2 - hatchW, floorY + H + .24, hz)
    gbox(roofGuide, .16, .16, hatchD, cx + W / 2, floorY + H + .24, hz)
    chevron(roofGuide, hx, floorY + H + 2.0, hz)
    guideLabel(roofGuide, 'HATCH', hx, floorY + H + 3.2, hz, 6)
    // Lift cab opening frame + label (exit guidance from inside).
    for (const side of [-1, 1])
      gbox(roofGuide, .16, 3.2, .16, lift.x + 1.78, floorY + 1.6, lift.z + side * 1.55)
    gbox(roofGuide, .16, .18, 3.3, lift.x + 1.78, floorY + 3.3, lift.z)
    guideLabel(roofGuide, 'LIFT', lift.x + 1.4, floorY + 3.95, lift.z, 5.5)
    // Street lift door frame, chevron, label and a short light beam.
    for (const dz of [.42, 2.18])
      gbox(streetGuide, .8, 3.2, .18, sx + 3.5, 1.6, sz + dz)
    gbox(streetGuide, .8, .2, 1.95, sx + 3.5, 3.3, sz + 1.3)
    chevron(streetGuide, sx + 4.7, 4.7, sz + 1.3)
    guideLabel(streetGuide, 'ENTER · GROUND', sx + 4.5, 5.9, sz + 1.3, 10.5)
    guideLabel(streetGuide, 'LIFT ↑', sx + GROUND_FLOOR.lift.dx, 4.35, sz + GROUND_FLOOR.lift.dz, 6)
    const beam = new T.Mesh(GEO.cyl, new T.MeshBasicMaterial({color: trim,
      transparent: true, opacity: .15, blending: T.AdditiveBlending,
      depthWrite: false, side: T.DoubleSide}))
    beam.scale.set(.55, 10, .55)
    beam.position.set(sx + 4.4, 5, sz + 1.3)
    beam.frustumCulled = false
    streetGuide.add(beam)
    roofGuide.visible = streetGuide.visible = false

    // ---- two residents wandering the furnished interior -------------
    // Wander points kept clear of each type's furniture.
    const waypoints = {
      Bakery: [[-3.6, -3.2], [.8, -3.4], [4.8, -2.6], [-4.4, 3.2], [1.8, 3.6], [5.6, 1.2]],
      Clinic: [[-4.6, -3.6], [-5.8, .8], [-1.5, -1.2], [1.2, 2.4], [-2.8, 4.2], [3.4, -1.4]],
      Arcade: [[-3.2, 1.9], [.6, 2.2], [3.6, .4], [-6.4, 3.4], [1.4, -3.6], [-5.6, -4.2]],
      Hotel: [[-.6, -2.6], [2.6, 1.2], [-1.8, 3.8], [3.2, 4.6], [-4.6, -3.0], [.4, -.6]]
    }[type] ?? [[-4.2, .4], [-.5, 2.6], [3.4, -.6], [0, -3.4], [-5.8, 3.2], [4.6, 3.4]]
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
    ctx.scene.add(group, far, streetGroup, roofGuide, streetGuide)
    buildings.push({type, role: INTERIOR_ROLES[type], group, detail, far, streetGroup,
      streetDetail, colliders, panes,
      light, shopLight, centre: {x: cx, z: cz}, floorY, W, D, H, lift, beacon,
      // street is the actual lift door (map marker / waypoint /
      // travel target); pavilion is the lobby centre (lift trigger).
      street: {x: entry.streetDoor.x, z: entry.streetDoor.z},
      pavilion: street, entry, roofGuide, streetGuide, chevrons,
      npcs, npc: npcs[0], waypoints})
    await tick('interior:'+type)
  }

  const lightPool = Array.from({length:4},() => {
    const light = new T.PointLight(0xffe2b0,0,36,1.6)
    ctx.scene.add(light); return light
  })
  let liftCooldown = 0, elapsed = 0, legendAt = 0
  const guide = createEntryGuide(MAP_ENTRY_LEGEND)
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
    // Quality governor sheds interior radius too, not just pixels.
    const lod = ctx.quality?.detail ?? 1
    const desiredLights = []
    for (const b of buildings) {
      const roofDist = Math.hypot(player.x - b.centre.x, player.y - b.floorY,
        player.z - b.centre.z)
      const streetDist = Math.hypot(player.x - b.pavilion.x, player.y - 2, player.z - b.pavilion.z)
      b.group.visible = roofDist < INTERIOR_LOD.building*lod
      // Beacon/sign would fill the interior view close up, and are
      // pointless across the city.
      b.far.visible = roofDist > 28 && roofDist < 650
      b.detail.visible = roofDist < INTERIOR_LOD.detail*lod
      b.streetGroup.visible = streetDist < INTERIOR_LOD.street*lod
      b.streetDetail.visible = streetDist < INTERIOR_LOD.streetDetail*lod
      if (roofDist < INTERIOR_LOD.light)
        desiredLights.push({d:roofDist,place:b.light,
          intensity:14 + 46 * lamp})
      if (streetDist < 60)
        desiredLights.push({d:streetDist,place:b.shopLight,
          intensity:8 + 26 * lamp})
      b.beacon.material.opacity = .10 + .08 * Math.sin(elapsed * 2.4)
      // Entry markers: culled to the building's neighbourhood, and
      // height-gated so street markers don't show from the roof (or
      // rooftop markers through the host building from the street).
      b.roofGuide.visible = roofDist < ENTRY_MARKER_RANGE && player.y > b.floorY - 16
      b.streetGuide.visible = streetDist < ENTRY_MARKER_RANGE && player.y < 12
      if (b.roofGuide.visible || b.streetGuide.visible)
        for (const c of b.chevrons) c.mesh.position.y = c.y + Math.sin(elapsed * 3) * .22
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
        if (paneDistance(pane, player) < 1.3 && glassBreaks(motor.velocity.length()))
          breakPane(pane)
      }
      // Elevator: jump inside the cab to ride down; jump in/at the
      // street storefront to ride up.
      if (liftCooldown <= 0 && input?.jumpDown) {
        const inCab = Math.abs(player.x - b.lift.x) < 1.7 &&
          Math.abs(player.z - b.lift.z) < 1.7 && Math.abs(player.y - b.floorY) < 2.2
        const atShop = player.y < 5 &&
          (Math.hypot(player.x-(b.pavilion.x+GROUND_FLOOR.lift.dx),
            player.z-(b.pavilion.z+GROUND_FLOOR.lift.dz)) < 2.3 ||
           Math.hypot(player.x-(b.pavilion.x+GROUND_FLOOR.stairs.x1),
             player.z-(b.pavilion.z+GROUND_FLOOR.stairs.z)) < 1.9)
        if (inCab) {
          respawn([b.pavilion.x + GROUND_FLOOR.lift.dx + .4, .3,
            b.pavilion.z + GROUND_FLOOR.lift.dz], motor.yaw)
          liftCooldown = 1.2
        } else if (atShop) {
          respawn([b.lift.x, b.floorY + .25, b.lift.z], motor.yaw)
          liftCooldown = 1.2
        }
      }
    }
    // HUD prompt + first-time toast + big-map legend.
    const state = guideState(buildings, player)
    if (state && state.nearDist < 65) guide.toastOnce()
    guide.prompt(state)
    if (elapsed - legendAt > .3) {
      legendAt = elapsed
      guide.mapLegend(buildings.length > 0 && typeof document !== 'undefined' &&
        !!document.querySelector('#atlas-title')?.getClientRects().length)
    }
    desiredLights.sort((a,b) => a.d-b.d)
    lightPool.forEach((light,i) => {
      const want = desiredLights[i]
      if (!want) { light.intensity = 0; return }
      light.position.set(want.place.x,want.place.y,want.place.z)
      light.distance = want.place.dist; light.decay = want.place.decay
      light.intensity = want.intensity
    })
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i]; s.life -= dt; s.vy -= 18 * dt
      s.mesh.position.x += s.vx * dt
      s.mesh.position.y += s.vy * dt
      s.mesh.position.z += s.vz * dt
      s.mesh.rotation.x += dt * 7; s.mesh.rotation.z += dt * 5
      if (s.life <= 0) { ctx.scene.remove(s.mesh); shards.splice(i, 1) }
    }
  }
  function shapes(player) {
    const out = []
    for (const b of buildings) {
      // Distance-filter like the subway: 516 colliders through every
      // physics update was pure overhead across the city.
      if (player && Math.hypot(b.centre.x-player.x,b.centre.z-player.z) > 220 &&
          Math.hypot(b.pavilion.x-player.x,b.pavilion.z-player.z) > 220) continue
      for (const c of b.colliders)
        if (!(c.tag === 'glass' && b.panes.some(p => p.collider === c && p.broken))) out.push(c)
    }
    return out
  }
  const inspection = createInspectionObjects(ctx,buildings.map(b=>({
    name:b.type,x:b.pavilion.x+1.55,y:1.28,z:b.pavilion.z+.45})),settings)
  const stepWithInspection=(dt,player,action,input,lamp)=>{
    step(dt,player,action,input,lamp)
    return inspection.step(dt,player,input)
  }
  return {step:stepWithInspection, shapes, buildings, inspection}
}

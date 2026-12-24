import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {makeFigure, poseFigure} from './npc-figure.js'
import {createEntryGuide} from '../hud.js'
import {MAP_ENTRY_LEGEND, STREET_Y} from '../map-places.js'
export {STREET_Y}
import {createInspectionObjects} from './inspection.js'

// Five explorable landmark interiors, replacing the ten generic
// rooftop buildings: Grand Central Terminal's main concourse, the
// NYPL Rose Main Reading Room, and the Empire State / Chrysler /
// Flatiron lobbies. Each is modelled on the real room at near-real
// scale (concourse vault + constellation ceiling + arched windows +
// four-faced clock over the information booth; reading-room oak
// tables, brass lamps and two-storey stacks; Art Deco marble,
// aluminium and onyx lobbies) with the repo's sourced CC0 PBR sets
// (Poly Haven / ambientCG in art/textures/, colour+normal+roughness)
// on the big surfaces and canvas-painted detail (murals, departure
// boards, clock faces, directories) where a texture set cannot.
//
// Entry is from the sidewalk at the landmark's real front door: a
// stone porch with open bronze doors, signage and a warm lit reveal
// stands on the pavement in front of each facade (Sunset backdrop
// landmarks and the native Manhattan ones alike). Walking through
// the doorway crosses into the interior cell, built at full scale
// beneath the landmark itself (same x/z, floor at CELL_Y, well
// below the subway at y=-25..-32), so the map, guidance and
// distance culling all stay truthful and the room is never squeezed
// into a backdrop shell or clipped by the native building's solid
// footprint. The cell's south doorway leads back out to the same
// sidewalk spot. A short fade masks the threshold crossing.
//
// The sess-1681983835 landmark downloads (files 0-11) were checked
// and none ships as a room: the five Sketchfab exterior scans are
// baked-texture photogrammetry; ESB.rar is a 90k-face exterior
// model with no lobby; the Grand Central entrance zip is a
// 524k-face photogrammetry fragment. They served as visual
// reference only. The general interior downloads (files 12-18)
// DO ship, as decimated slices in the lazy interior-assets chunk
// (scripts/interior-assets.mjs): One Blackfriars lobby shell/
// furniture/pillars in the Empire/Chrysler lobbies, the Building
// Lobby After Hours pod in Chrysler/Flatiron, Library Hall
// bookcase/end/arch bays and the vintage living-room lounge in
// NYPL (vintage again in Flatiron), and the Palau Moja hall scan
// as a point-cloud exhibit in Grand Central. Metro station slices
// from the same chunk dress the subway (subway.js). File 15 is
// byte-identical to the train interior (file 0, already shipped);
// Fab Bank Interior + Unity Japan Office are library-only, no
// files. Slices load only near/inside a room; colliders are
// static and present whether or not the chunk has landed.
//
// Perf: static geometry merged per material, cells invisible unless
// the player is inside them, porches culled past 170 m, entry
// markers past 95 m, a fixed pool of point lights (never toggled
// visible — that recompiled every lit material and froze the game),
// residents only animated while their room is occupied.

export const CELL_Y = STREET_Y - 72
export const INTERIOR_LOD = {porch: 170, marker: 95, npcDetail: 55}

// Door specs per city. `door` is the threshold on the sidewalk,
// `dir` the outward normal (the player walks against it to enter),
// `centre` the landmark centre the cell sits beneath, `doorY` the
// pavement height there (the library terrace sits above the street).
export const LANDMARK_INTERIORS = [
  {id: 'grand-central', name: 'Grand Central Terminal', short: 'Grand Central',
    room: 'Main Concourse', accent: 0xd9a441, accentCss: '#ffd27a',
    W: 84, D: 40, H: 30, residents: 7,
    sunset: {centre: [175, -750], door: [175, -731], dir: [0, 1]},
    manhattan: {centre: [761, 396], door: [714, 396], dir: [-1, 0]}},
  {id: 'nypl', name: 'New York Public Library', short: 'NYPL',
    room: 'Rose Main Reading Room', accent: 0x2e6b4f, accentCss: '#7fe0b2',
    W: 88, D: 27, H: 17, residents: 6,
    sunset: {centre: [-430, -745], door: [-430, -719], dir: [0, 1]},
    manhattan: {centre: [603, 0], door: [603, 52], dir: [0, 1], doorY: STREET_Y + 1.5}},
  {id: 'empire-state', name: 'Empire State Building', short: 'Empire State',
    room: 'Art Deco Lobby', accent: 0xc9a227, accentCss: '#f5d67b',
    W: 58, D: 30, H: 16, residents: 5,
    sunset: {centre: [575, -1200], door: [575, -1161], dir: [0, 1]},
    manhattan: {centre: [1, 4], door: [33, 4], dir: [1, 0]}},
  {id: 'chrysler', name: 'Chrysler Building', short: 'Chrysler',
    room: 'Lobby', accent: 0xb08d57, accentCss: '#ffcf8a',
    W: 46, D: 30, H: 15, residents: 5,
    sunset: {centre: [1000, -1230], door: [1000, -1197], dir: [0, 1]},
    manhattan: {centre: [731, 595], door: [698, 595], dir: [-1, 0]}},
  {id: 'flatiron', name: 'Flatiron Building', short: 'Flatiron',
    room: 'Lobby', accent: 0x9a5a40, accentCss: '#ffb08a',
    W: 36, D: 32, H: 13, residents: 4,
    sunset: {centre: [-170, -855], door: [-170, -814], dir: [0, 1]},
    manhattan: {centre: [-878, 112], door: [-847, 99], dir: [1, 0]}},
]
export const INTERIOR_TYPES = LANDMARK_INTERIORS.map(l => l.name)

// Sourced slice placements per room, in room-local metres (x along
// the room width, z toward the entry door). `dim` is the slice's
// unscaled glTF footprint [w,h,d]; `pod` placements get perimeter
// colliders with a door gap on their local +z face, `collide`
// placements one box of [w,h,d] at the placement scale. The Palau
// exhibit is walk-through points on a plinth, so it has neither.
export const SLICE_PLACEMENTS = {
  'grand-central': [
    {slice: 'palau', x: 0, z: -13, ry: 0, s: .62, dim: [11, 14.3, 10.88]},
  ],
  'nypl': [
    {slice: 'libraryBay', x: -33, z: .85, ry: -Math.PI / 2, s: 1,
      dim: [.28, 2.16, 2.14], collide: [.4, 2.16, 2.14]},
    {slice: 'libraryBay', x: -21, z: -.85, ry: Math.PI / 2, s: 1,
      dim: [.28, 2.16, 2.14], collide: [.4, 2.16, 2.14]},
    {slice: 'libraryBay', x: 21, z: .85, ry: -Math.PI / 2, s: 1,
      dim: [.28, 2.16, 2.14], collide: [.4, 2.16, 2.14]},
    {slice: 'libraryBay', x: 33, z: -.85, ry: Math.PI / 2, s: 1,
      dim: [.28, 2.16, 2.14], collide: [.4, 2.16, 2.14]},
    {slice: 'libraryEnd', x: -41.6, z: 0, ry: Math.PI / 2, s: 1,
      dim: [3.37, 4.67, .19], collide: [3.37, 4.67, .4]},
    {slice: 'libraryEnd', x: 41.6, z: 0, ry: -Math.PI / 2, s: 1,
      dim: [3.37, 4.67, .19], collide: [3.37, 4.67, .4]},
    {slice: 'libraryArch', x: -39.5, z: 9.5, ry: Math.PI / 2, s: .9,
      dim: [.46, 4.46, 2.59], collide: [.5, 4.01, 2.33]},
    {slice: 'libraryArch', x: 39.5, z: -9.5, ry: -Math.PI / 2, s: .9,
      dim: [.46, 4.46, 2.59], collide: [.5, 4.01, 2.33]},
    {slice: 'vintageLounge', x: 35.5, z: 7.8, ry: -.35, s: .95,
      dim: [5.67, 2.36, 6.11], collide: [5.39, 1.1, 5.8]},
  ],
  'empire-state': [
    {slice: 'londonShell', x: -19, z: 0, ry: Math.PI / 2, s: .42,
      dim: [24.92, 10.63, 33.88], pod: true},
    {slice: 'londonFurniture', x: 19, z: 0, ry: -Math.PI / 2, s: .55,
      dim: [15.95, 6.03, 22.6], collide: [8.77, 1.4, 12.43]},
    {slice: 'londonPillar', x: -6.5, z: 8.6, ry: 0, s: .8, sy: .62,
      dim: [1.15, 9.81, 2.31], collide: [.92, 6.08, 1.85]},
    {slice: 'londonPillar', x: 6.5, z: 8.6, ry: 0, s: .8, sy: .62,
      dim: [1.15, 9.81, 2.31], collide: [.92, 6.08, 1.85]},
  ],
  'chrysler': [
    {slice: 'afterHours', x: -13.5, z: -3, ry: Math.PI / 2, s: .72,
      dim: [10.69, 3.89, 14.53], pod: true},
    {slice: 'londonFurniture', x: 14, z: 1.5, ry: Math.PI / 2, s: .45,
      dim: [15.95, 6.03, 22.6], collide: [7.18, 1.3, 10.17]},
  ],
  'flatiron': [
    {slice: 'vintageLounge', x: 0, z: -5.5, ry: 0, s: 1,
      dim: [5.67, 2.36, 6.11], collide: [5.67, 1.1, 6.11]},
    {slice: 'afterHours', x: 11.5, z: 8, ry: -Math.PI / 2, s: .6,
      dim: [10.69, 3.89, 14.53], pod: true},
    {slice: 'londonPillar', x: -5, z: 9.6, ry: 0, s: .8, sy: .55,
      dim: [1.15, 9.81, 2.31], collide: [.92, 5.4, 1.85]},
    {slice: 'londonPillar', x: 5, z: 9.6, ry: 0, s: .8, sy: .55,
      dim: [1.15, 9.81, 2.31], collide: [.92, 5.4, 1.85]},
  ],
}

// Where a player standing at `player` is relative to the landmarks:
// inside a cell, at its exit doorway, at a street door, or near one.
// Pure over building records; the HUD wording lives in hud.js.
export function guideState(buildings, player) {
  let best = null
  const consider = (rank, kind, b, dist) => {
    if (!best || rank < best.rank || (rank === best.rank && dist < best.dist))
      best = {rank, kind, name: b.name, room: b.room, dist, nearDist: dist}
  }
  for (const b of buildings) {
    const c = b.cell
    const inside = Math.abs(player.x - c.cx) < c.W / 2 + 1 &&
      Math.abs(player.z - c.cz) < c.D / 2 + 1 &&
      player.y > c.floorY - 2 && player.y < c.floorY + c.H + 2
    if (inside) {
      const exitDist = Math.hypot(player.x - b.exit.x, player.z - b.exit.z)
      consider(0, exitDist < 5 ? 'exit' : 'inside', b, exitDist)
      continue
    }
    const door = b.entry.streetDoor
    const d = Math.hypot(player.x - door.x, player.z - door.z)
    if (Math.abs(player.y - door.y) < 7) {
      if (d < 14) consider(1, 'streetDoor', b, d)
      else if (d < 55) consider(3, 'near', b, d)
    }
  }
  return best
}

// ---- shared geometry / materials / textures ------------------------
const GEO = {
  box: new T.BoxGeometry(1, 1, 1),
  cyl: new T.CylinderGeometry(.5, .5, 1, 18),
  cylLow: new T.CylinderGeometry(.5, .5, 1, 10),
  sphere: new T.SphereGeometry(.5, 16, 12),
  cone: new T.CylinderGeometry(.16, .5, 1, 16),
  plane: new T.PlaneGeometry(1, 1),
  torus: new T.TorusGeometry(.44, .06, 10, 28),
}
// Arched pane: rectangle with a semicircular head, unit width/height
// scaled per use (the head stretches with height, so author w/h near
// the real proportions).
const archCache = new Map()
function archGeo(w, h) {
  const key = `${w}x${h}`
  if (!archCache.has(key)) {
    const r = w / 2, s = new T.Shape()
    s.moveTo(-r, -h / 2); s.lineTo(r, -h / 2); s.lineTo(r, h / 2 - r)
    s.absarc(0, h / 2 - r, r, 0, Math.PI, false)
    s.lineTo(-r, -h / 2)
    archCache.set(key, new T.ShapeGeometry(s, 20))
  }
  return archCache.get(key)
}
// Sourced CC0 PBR sets (art/textures/). Literal URLs so Vite emits
// each WebP as its own asset; in node/tests there is no document and
// materials fall back to their flat tint.
const PBR = {
  marble: {color: new URL('../../art/textures/polyhaven-marble-tiles/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-marble-tiles/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-marble-tiles/roughness.webp', import.meta.url).href},
  terrazzo: {color: new URL('../../art/textures/polyhaven-terrazzo-tiles/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-terrazzo-tiles/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-terrazzo-tiles/roughness.webp', import.meta.url).href},
  woodFloor: {color: new URL('../../art/textures/polyhaven-wooden-floor-02/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-wooden-floor-02/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-wooden-floor-02/roughness.webp', import.meta.url).href},
  concrete: {color: new URL('../../art/textures/polyhaven-concrete-wall-008/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-concrete-wall-008/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-concrete-wall-008/roughness.webp', import.meta.url).href},
  paving: {color: new URL('../../art/textures/ambientcg-pavingstones036/color.webp', import.meta.url).href, normal: new URL('../../art/textures/ambientcg-pavingstones036/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/ambientcg-pavingstones036/roughness.webp', import.meta.url).href},
  diamondTile: {color: new URL('../../art/textures/polyhaven-interior-tiles/color.webp', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-interior-tiles/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-interior-tiles/roughness.webp', import.meta.url).href},
  carpet: {color: new URL('../../art/textures/ambientcg-carpet016/color.webp', import.meta.url).href, normal: new URL('../../art/textures/ambientcg-carpet016/normal.webp', import.meta.url).href, roughness: new URL('../../art/textures/ambientcg-carpet016/roughness.webp', import.meta.url).href},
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
function pbrMaterial(set, rx, ry, {tint = 0xffffff, rough = 1, metal = 0,
  normalScale = .7} = {}) {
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
    tex.anisotropy = 8
    tex.colorSpace = T.SRGBColorSpace
    texCache.set(key, tex)
  }
  return texCache.get(key)
}
const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647
// Stone ashlar: coursed blocks with subtle tone variation + joints.
const ashlarTex = (base, joint, rx, ry) => canvasTex(`ashlar${base}/${rx}/${ry}`, 512, 512, (g, w, h) => {
  const rand = rng(1913)
  g.fillStyle = joint; g.fillRect(0, 0, w, h)
  const rows = 6
  for (let r = 0; r < rows; r++) {
    const y = r * h / rows, off = r % 2 ? -64 : 0
    for (let x = off; x < w; x += 128) {
      const v = .92 + rand() * .16
      g.fillStyle = shade(base, v)
      g.fillRect(x + 3, y + 3, 122, h / rows - 6)
      for (let i = 0; i < 90; i++) {
        g.fillStyle = `rgba(90,75,55,${rand() * .08})`
        g.fillRect(x + rand() * 122, y + rand() * h / rows, 2, 2)
      }
    }
  }
}, rx, ry)
function shade(hex, v) {
  const n = parseInt(hex.slice(1), 16)
  const c = [n >> 16 & 255, n >> 8 & 255, n & 255]
    .map(x => Math.max(0, Math.min(255, Math.round(x * v))))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}
// Oak panelling: stiles, rails and raised panels.
const oakTex = (rx, ry) => canvasTex(`oak/${rx}/${ry}`, 512, 512, (g, w, h) => {
  const rand = rng(1911)
  g.fillStyle = '#6e4a2c'; g.fillRect(0, 0, w, h)
  for (let p = 0; p < 2; p++) {
    const x = p * 256
    g.fillStyle = '#7d5533'; g.fillRect(x + 26, 26, 204, h - 52)
    g.fillStyle = '#8a6038'; g.fillRect(x + 52, 52, 152, h - 104)
    g.strokeStyle = 'rgba(40,22,8,.7)'; g.lineWidth = 5
    g.strokeRect(x + 26, 26, 204, h - 52); g.strokeRect(x + 52, 52, 152, h - 104)
    for (let i = 0; i < 46; i++) {
      g.strokeStyle = `rgba(52,30,12,${.1 + rand() * .2})`; g.lineWidth = 1.5
      g.beginPath(); const gx = x + 30 + rand() * 196
      g.moveTo(gx, 0); g.bezierCurveTo(gx + 6, h * .3, gx - 6, h * .7, gx, h); g.stroke()
    }
  }
}, rx, ry)
const booksTex = (rx = 3, ry = 2) => canvasTex(`books/${rx}/${ry}`, 512, 256, (g, w, h) => {
  const rand = rng(42)
  g.fillStyle = '#2e2015'; g.fillRect(0, 0, w, h)
  const cols = ['#9c3d38', '#335270', '#347b79', '#c08a3e', '#5b4a68', '#7a2e35',
    '#435968', '#d8d2c4', '#2f5d5a', '#b56847', '#1f2937', '#8a5a72', '#6b3a24']
  for (let shelf = 0; shelf < 3; shelf++) {
    const y0 = shelf * 86
    let x = 6
    while (x < w - 14) {
      const bw = 10 + rand() * 18, bh = 56 + rand() * 20
      g.fillStyle = cols[Math.floor(rand() * cols.length)]
      g.fillRect(x, y0 + 80 - bh, bw, bh)
      g.fillStyle = 'rgba(255,240,200,.55)'; g.fillRect(x + 2, y0 + 84 - bh, bw - 4, 3)
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x + bw - 3, y0 + 80 - bh, 3, bh)
      x += bw + 2
    }
    g.fillStyle = '#54382a'; g.fillRect(0, y0 + 80, w, 7)
  }
}, rx, ry)
// Grand Central's celestial ceiling: teal vault, gilt stars and
// constellation figures (abstracted, as the real one is reversed).
const constellationTex = () => canvasTex('constellation', 1024, 512, (g, w, h) => {
  const rand = rng(1913)
  const grad = g.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#2e6f6a'); grad.addColorStop(.5, '#357a72'); grad.addColorStop(1, '#2a655f')
  g.fillStyle = grad; g.fillRect(0, 0, w, h)
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(255,240,200,${.25 + rand() * .75})`
    const s = rand() < .06 ? 3.2 : 1.6
    g.fillRect(rand() * w, rand() * h, s, s)
  }
  g.strokeStyle = 'rgba(240,210,140,.85)'; g.lineWidth = 2
  for (let c = 0; c < 7; c++) {
    let x = 60 + rand() * (w - 160), y = 50 + rand() * (h - 120)
    g.beginPath(); g.moveTo(x, y)
    const pts = [[x, y]]
    for (let i = 0; i < 6; i++) {
      x += (rand() - .35) * 110; y += (rand() - .5) * 80
      g.lineTo(x, y); pts.push([x, y])
    }
    g.stroke()
    for (const [px, py] of pts) {
      g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(px, py, 4.5, 0, 7); g.fill()
    }
  }
  g.strokeStyle = 'rgba(240,210,140,.35)'; g.lineWidth = 3
  for (let x = 0; x <= w; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke() }
}, 3, 1)
const clockTex = () => canvasTex('clockface', 256, 256, (g, w, h) => {
  g.fillStyle = '#f7efda'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill()
  g.strokeStyle = '#8a6a2a'; g.lineWidth = 8
  g.beginPath(); g.arc(128, 128, 118, 0, 7); g.stroke()
  g.fillStyle = '#2a2118'; g.font = '800 34px Georgia,serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  const numerals = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
  numerals.forEach((n, i) => {
    const a = i / 12 * Math.PI * 2
    g.fillText(n, 128 + Math.sin(a) * 88, 128 - Math.cos(a) * 88)
  })
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2, r0 = i % 5 ? 108 : 100
    g.strokeStyle = '#2a2118'; g.lineWidth = i % 5 ? 2 : 4
    g.beginPath()
    g.moveTo(128 + Math.sin(a) * r0, 128 - Math.cos(a) * r0)
    g.lineTo(128 + Math.sin(a) * 114, 128 - Math.cos(a) * 114); g.stroke()
  }
})
const boardTex = (title, rows) => canvasTex(`board${title}`, 1024, 384, (g, w, h) => {
  g.fillStyle = '#14161c'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#e8c87a'; g.font = '800 44px system-ui,sans-serif'
  g.textAlign = 'left'; g.fillText(title, 36, 58)
  g.font = '600 34px ui-monospace,monospace'
  rows.forEach((r, i) => {
    const y = 122 + i * 46
    g.fillStyle = i % 2 ? '#cfd6e4' : '#f2e8ce'
    g.fillText(r[0], 36, y); g.fillText(r[1], 430, y)
    g.fillStyle = '#8fd0a8'; g.fillText(r[2], 760, y)
  })
})
const signTex = (text, bg, fg, sub = '') => canvasTex(`sign${text}${sub}`, 1024, 160, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h)
  g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(10, 10, w - 20, h - 20)
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = '800 62px Georgia,serif'
  g.fillText(text.toUpperCase(), w / 2, sub ? h / 2 - 22 : h / 2, w - 60)
  if (sub) { g.font = '600 34px Georgia,serif'; g.fillText(sub, w / 2, h / 2 + 38) }
})
// Painted vista seen through the open street doors: warm hall glow,
// arched windows and a clock silhouette, so the threshold reads as a
// real lobby beyond rather than a black hole.
const vistaTex = id => canvasTex(`vista${id}`, 512, 512, (g, w, h) => {
  const grad = g.createRadialGradient(w / 2, h * .42, 40, w / 2, h * .5, w * .75)
  grad.addColorStop(0, '#ffe6b8'); grad.addColorStop(.55, '#c98d4e'); grad.addColorStop(1, '#4a2e18')
  g.fillStyle = grad; g.fillRect(0, 0, w, h)
  g.fillStyle = 'rgba(255,248,225,.92)'
  for (const x of [70, 196, 322]) {
    g.beginPath(); g.moveTo(x, h * .78); g.lineTo(x, h * .3)
    g.arc(x + 45, h * .3, 45, Math.PI, 0); g.lineTo(x + 90, h * .78); g.closePath(); g.fill()
  }
  g.fillStyle = 'rgba(60,36,16,.85)'
  for (const x of [112, 238, 364]) g.fillRect(x, h * .18, 6, h * .6)
  g.fillRect(40, h * .48, w - 80, 6)
  if (id === 'grand-central') {
    g.fillStyle = '#fff6dd'; g.beginPath(); g.arc(w / 2, h * .62, 34, 0, 7); g.fill()
    g.strokeStyle = '#2a2118'; g.lineWidth = 5
    g.beginPath(); g.moveTo(w / 2, h * .62); g.lineTo(w / 2, h * .62 - 24); g.stroke()
    g.beginPath(); g.moveTo(w / 2, h * .62); g.lineTo(w / 2 + 17, h * .62 + 8); g.stroke()
    g.fillStyle = 'rgba(60,36,16,.9)'; g.fillRect(w / 2 - 52, h * .7, 104, h * .3)
  }
  const floor = g.createLinearGradient(0, h * .78, 0, h)
  floor.addColorStop(0, 'rgba(255,230,190,.75)'); floor.addColorStop(1, 'rgba(90,55,25,.95)')
  g.fillStyle = floor; g.fillRect(0, h * .78, w, h * .22)
})
// Deco ceiling mural: sunburst, gears and skyline silhouette.
const muralTex = kind => canvasTex(`mural${kind}`, 1024, 512, (g, w, h) => {
  const rand = rng(kind === 'empire' ? 1931 : 1930)
  g.fillStyle = kind === 'empire' ? '#274b63' : '#3a2c22'; g.fillRect(0, 0, w, h)
  g.save(); g.translate(w / 2, h * .62)
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * Math.PI * 2
    g.strokeStyle = i % 2 ? 'rgba(232,200,122,.85)' : 'rgba(200,160,90,.5)'
    g.lineWidth = i % 2 ? 7 : 3
    g.beginPath(); g.moveTo(Math.cos(a) * 70, Math.sin(a) * 46)
    g.lineTo(Math.cos(a) * 470, Math.sin(a) * 300); g.stroke()
  }
  g.restore()
  g.fillStyle = '#e8c87a'; g.beginPath(); g.arc(w / 2, h * .62, 58, 0, 7); g.fill()
  g.fillStyle = kind === 'empire' ? '#1c3648' : '#2a1f16'
  let x = 0
  while (x < w) {
    const bw = 40 + rand() * 70, bh = 60 + rand() * 150
    g.fillRect(x, h - bh, bw, bh)
    if (rand() < .5) g.fillRect(x + bw * .3, h - bh - 34, bw * .4, 34)
    x += bw + 6
  }
  g.fillStyle = 'rgba(255,230,170,.9)'
  for (let i = 0; i < 260; i++) g.fillRect(rand() * w, h * .55 + rand() * h * .42, 4, 6)
  if (kind === 'chrysler') {
    g.fillStyle = '#e8c87a'
    for (let i = 0; i < 9; i++) {
      const tx = 70 + i * 112
      g.beginPath(); g.moveTo(tx, 92); g.lineTo(tx + 34, 150); g.lineTo(tx - 34, 150)
      g.closePath(); g.fill()
    }
  }
})
// Aluminium relief skyline panel (Empire lobby's famous end wall).
const reliefTex = () => canvasTex('relief', 1024, 512, (g, w, h) => {
  const rand = rng(1931)
  const grad = g.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#c8ccd4'); grad.addColorStop(1, '#9aa0ac')
  g.fillStyle = grad; g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(70,76,90,.8)'; g.lineWidth = 4; g.strokeRect(18, 18, w - 36, h - 36)
  const tower = (cx, tw, th) => {
    g.fillStyle = '#7e8594'
    g.fillRect(cx - tw / 2, h - 60 - th, tw, th)
    g.fillRect(cx - tw * .32, h - 60 - th - 46, tw * .64, 46)
    g.fillRect(cx - 4, h - 60 - th - 104, 8, 58)
    g.fillStyle = 'rgba(255,240,200,.95)'
    for (let y = h - 80 - th; y < h - 76; y += 22)
      for (let x = cx - tw / 2 + 8; x < cx + tw / 2 - 8; x += 18)
        if (rand() < .6) g.fillRect(x, y, 7, 11)
  }
  tower(w / 2, 130, 300); tower(w * .2, 92, 210); tower(w * .8, 92, 190)
  tower(w * .36, 64, 150); tower(w * .64, 64, 140)
  g.fillStyle = '#5c626e'; g.fillRect(40, h - 62, w - 80, 8)
})
const directoryTex = (title, lines) => canvasTex(`dir${title}`, 512, 768, (g, w, h) => {
  g.fillStyle = '#1e1a16'; g.fillRect(0, 0, w, h)
  g.strokeStyle = '#c9a227'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28)
  g.fillStyle = '#e8c87a'; g.textAlign = 'center'
  g.font = '800 44px Georgia,serif'; g.fillText(title, w / 2, 84, w - 60)
  g.font = '600 30px system-ui,sans-serif'; g.textAlign = 'left'
  lines.forEach((s, i) => {
    g.fillStyle = i % 2 ? '#cfc4ae' : '#f2e8ce'
    g.fillText(s, 52, 168 + i * 56, w - 100)
  })
})
// Elevator door with inlaid sunburst (Chrysler) / stepped deco lines.
const liftDoorTex = kind => canvasTex(`lift${kind}`, 256, 512, (g, w, h) => {
  g.fillStyle = kind === 'chrysler' ? '#7a4a2c' : '#8c6a34'; g.fillRect(0, 0, w, h)
  const rand = rng(7)
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = `rgba(40,20,8,${.12 + rand() * .2})`; g.lineWidth = 2
    g.beginPath(); const x = rand() * w
    g.moveTo(x, 0); g.bezierCurveTo(x + 8, h * .3, x - 8, h * .7, x, h); g.stroke()
  }
  g.strokeStyle = '#e8c87a'; g.lineWidth = 5
  if (kind === 'chrysler') {
    g.save(); g.translate(w / 2, h * .34)
    for (let i = 0; i < 13; i++) {
      const a = Math.PI + i / 12 * Math.PI
      g.beginPath(); g.moveTo(0, 0)
      g.lineTo(Math.cos(a) * 104, Math.sin(a) * 150); g.stroke()
    }
    g.restore()
    g.beginPath(); g.arc(w / 2, h * .34, 30, Math.PI, 0); g.stroke()
  } else {
    for (let i = 0; i < 4; i++) g.strokeRect(26 + i * 18, 40 + i * 26, w - 52 - i * 36, h - 80 - i * 52)
  }
  g.fillStyle = 'rgba(20,14,8,.85)'; g.fillRect(w / 2 - 3, 0, 6, h)
})
const flagTex = () => canvasTex('flag', 256, 384, (g, w, h) => {
  for (let i = 0; i < 13; i++) {
    g.fillStyle = i % 2 ? '#f2ead8' : '#a62b32'
    g.fillRect(0, i * h / 13, w, h / 13 + 1)
  }
  g.fillStyle = '#2c3a6e'; g.fillRect(0, 0, w * .44, h * 7 / 13)
  g.fillStyle = '#fff'
  for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) {
    g.beginPath(); g.arc(14 + c * 21, 16 + r * 32, 4.5, 0, 7); g.fill()
  }
})
const photoTex = i => canvasTex(`photo${i}`, 384, 256, (g, w, h) => {
  const rand = rng(1902 + i * 31)
  const grad = g.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#d8c9a8'); grad.addColorStop(1, '#8a7350')
  g.fillStyle = grad; g.fillRect(0, 0, w, h)
  g.fillStyle = '#5c4a34'
  g.beginPath(); g.moveTo(w * .46, h); g.lineTo(w * .5, 18); g.lineTo(w * .54, h); g.closePath(); g.fill()
  for (let r = 0; r < 9; r++) for (const s of [-1, 1]) {
    g.fillStyle = 'rgba(255,240,205,.9)'
    g.fillRect(w / 2 + s * (14 + r * 3) - 5, 44 + r * 23, 10, 13)
  }
  g.fillStyle = 'rgba(70,54,36,.8)'
  for (let i2 = 0; i2 < 26; i2++) g.fillRect(rand() * w, h - 26 - rand() * 30, 16, 30)
})

const matCache = new Map()
function material(color, {rough = .72, metal = .05, map = null, emissive = 0,
  emissiveIntensity = .85, opacity = 1, side = T.FrontSide, normal = null,
  roughMap = null, normalScale = .7} = {}) {
  const key = `${color}/${rough}/${metal}/${map?.uuid ?? ''}/${normal?.uuid ?? ''}/` +
    `${roughMap?.uuid ?? ''}/${normalScale}/${emissive}/${emissiveIntensity}/${opacity}/${side}`
  if (!matCache.has(key)) {
    const m = new T.MeshStandardMaterial({color, roughness: rough, metalness: metal,
      emissive, emissiveIntensity: emissive ? emissiveIntensity : 0,
      transparent: opacity < 1, opacity, side})
    if (map) { m.map = map; if (emissive) m.emissiveMap = map }
    if (normal) { m.normalMap = normal; m.normalScale.setScalar(normalScale) }
    if (roughMap) m.roughnessMap = roughMap
    matCache.set(key, m)
  }
  return matCache.get(key)
}
const basicCache = new Map()
function basic(color, {map = null, opacity = 1} = {}) {
  const key = `${color}/${map?.uuid ?? ''}/${opacity}`
  if (!basicCache.has(key))
    basicCache.set(key, new T.MeshBasicMaterial({color, map,
      transparent: opacity < 1, opacity, side: T.DoubleSide, fog: true}))
  return basicCache.get(key)
}
function mesh(geo, w, h, d, mat, x, y, z, opts = {}) {
  const m = new T.Mesh(geo, mat)
  m.scale.set(w, h, d)
  m.position.set(x, y, z)
  if (opts.rx) m.rotation.x = opts.rx
  if (opts.ry) m.rotation.y = opts.ry
  if (opts.rz) m.rotation.z = opts.rz
  m.frustumCulled = false // whole-room distance culling instead
  return m
}
function label(text, color, w = 16) {
  if (typeof document === 'undefined') return new T.Group()
  const canvas = document.createElement('canvas')
  canvas.width = 1024; canvas.height = 160
  const g = canvas.getContext('2d')
  g.fillStyle = 'rgba(8,10,16,.72)'
  g.beginPath(); g.roundRect(112, 18, 800, 124, 28); g.fill()
  g.fillStyle = color; g.font = '800 64px system-ui,sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text.toUpperCase(), 512, 84, 760)
  const sprite = new T.Sprite(new T.SpriteMaterial({
    map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false}))
  sprite.scale.set(w, w / 6.4, 1)
  return sprite
}
// Bake static meshes into one mesh per material, in root-local space
// (so rotated porch groups merge correctly). Excluded subtrees
// (residents) stay dynamic.
function mergeStatic(root, exclude = new Set()) {
  root.updateMatrixWorld(true)
  const inv = new T.Matrix4().copy(root.matrixWorld).invert()
  const byMaterial = new Map(), remove = []
  const walk = obj => {
    if (exclude.has(obj)) return
    if (obj.isMesh) {
      const geo = obj.geometry.clone()
        .applyMatrix4(new T.Matrix4().multiplyMatrices(inv, obj.matrixWorld))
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
    merged.computeBoundingSphere()
    const m = new T.Mesh(merged, mat)
    m.frustumCulled = true
    root.add(m)
  }
}

// ---- room builder ---------------------------------------------------
// Local frame per room: x/z offsets from the cell centre, y height
// above the cell floor. Colliders land in world space directly.
class Room {
  constructor(spec, cx, cz, floorY, nextId) {
    this.spec = spec; this.cx = cx; this.cz = cz; this.floorY = floorY
    this.nextId = nextId
    this.group = new T.Group()
    this.colliders = []
    this.lights = []
    this.waypoints = []
    // Shared palette.
    this.stone = material(0xffffff, {map: ashlarTex('#e3d5b8', '#b3a07c', 10, 3), rough: .92})
    this.stonePlain = material(0xe2d4b4, {rough: .9})
    this.stoneDark = material(0xb3a07c, {rough: .92})
    this.marbleFloor = pbrMaterial('marble', 5, 3, {tint: 0xf2ead8, rough: .34})
    this.marbleWall = pbrMaterial('marble', 1.6, .8, {tint: 0xf6eeda, rough: .4})
    this.terrazzo = pbrMaterial('terrazzo', 6, 4, {tint: 0xe2d2b4, rough: .38})
    this.woodFloor = pbrMaterial('woodFloor', 12, 5, {tint: 0xc9a276, rough: .62})
    this.oak = material(0xffffff, {map: oakTex(8, 2), rough: .74})
    this.oakDark = material(0x5a3d24, {rough: .72})
    this.oakMid = material(0x7d5533, {rough: .7})
    this.brass = material(0xc9a227, {rough: .32, metal: .82})
    this.bronze = material(0x6e4f2a, {rough: .42, metal: .72})
    this.darkMetal = material(0x2b2f36, {rough: .45, metal: .6})
    this.blackMarble = pbrMaterial('marble', 3, 1.5, {tint: 0x655e68, rough: .3})
    this.glassDay = basic(0xf4e3bc)
    this.glassCool = basic(0xdcebf4)
    this.bulb = material(0xffe2b0, {emissive: 0xffc978, rough: .4})
    this.greenShade = material(0x1e6b4a, {emissive: 0x2e8a5e, emissiveIntensity: .55, rough: .35})
  }
  solid(x, y, z, w, h, d, yaw = 0, tag = 'building') {
    this.colliders.push({id: this.nextId(), x: this.cx + x, y: this.floorY + y,
      z: this.cz + z, w, h, d, yaw, vx: 0, vy: 0, vz: 0, tag, grip: true, roof: true})
  }
  // box(w,h,d,mat,dx,dy,dz,opts) — dy is the centre height.
  box(w, h, d, mat, x, y, z, opts = {}) {
    const m = mesh(opts.geo ?? GEO.box, w, h, d, mat,
      this.cx + x, this.floorY + y, this.cz + z, opts)
    this.group.add(m)
    if (opts.collide) {
      const [cw, ch, cd] = Array.isArray(opts.collide) ? opts.collide : [w, h, d]
      this.solid(x, y, z, cw, ch, cd, opts.yaw ?? opts.ry ?? 0, opts.tag)
    }
    return m
  }
  cyl(r, h, mat, x, y, z, opts = {}) {
    return this.box(r * 2, h, r * 2, mat, x, y, z, {...opts, geo: GEO.cyl})
  }
  plane(w, h, mat, x, y, z, opts = {}) {
    return this.box(w, h, 1, mat, x, y, z, {...opts, geo: GEO.plane})
  }
  arch(w, h, mat, x, y, z, ry = 0) {
    const m = new T.Mesh(archGeo(w, h), mat)
    m.position.set(this.cx + x, this.floorY + y, this.cz + z)
    m.rotation.y = ry
    m.frustumCulled = false
    this.group.add(m)
    return m
  }
  // Shell: floor slab + inlay border, four walls (south wall carries
  // the exit doorway, 4.4 m wide), ceiling slab. Wall material and
  // wainscot vary per room; openings are dressed over the walls
  // (glowing arches) since the cell has no real outside.
  shell({floor, wall, ceil, wainscot = null, ceilY = null, wallH = null}) {
    const {W, D, H} = this.spec, cy = ceilY ?? H, wy = wallH ?? cy
    this.box(W + 2, .3, D + 2, floor, 0, -.15, 0, {collide: [W + 2, .3, D + 2]})
    this.box(W - 3, .06, D - 3, floor, 0, .03, 0)
    // Walls: north/east/west solid; south split around the doorway.
    this.box(W + 1.2, wy, .6, wall, 0, wy / 2, -D / 2 - .3, {collide: true})
    for (const s of [-1, 1]) {
      this.box(.6, cy, D + 1.2, wall, s * (W / 2 + .3), cy / 2, 0, {collide: true})
      const segW = W / 2 - 2.2
      this.box(segW, wy, .6, wall, s * (2.2 + segW / 2), wy / 2, D / 2 + .3,
        {collide: true})
    }
    this.box(4.4, wy - 4.6, .6, wall, 0, 4.6 + (wy - 4.6) / 2, D / 2 + .3,
      {collide: true})
    if (ceil) this.box(W + 1.2, .5, D + 1.2, ceil, 0, cy + .25, 0, {collide: true})
    if (wainscot) {
      const {mat, h} = wainscot
      this.box(W - .4, h, .14, mat, 0, h / 2, -D / 2 + .08)
      for (const s of [-1, 1]) {
        this.box(.14, h, D - .4, mat, s * (W / 2 - .08), h / 2, 0)
        const segW = W / 2 - 2.2
        this.box(segW, h, .14, mat, s * (2.2 + segW / 2), h / 2, D / 2 - .08)
      }
      // Chair rail + skirting.
      this.box(W - .3, .14, .2, this.bronze, 0, h + .07, -D / 2 + .1)
      for (const s of [-1, 1])
        this.box(.2, .14, D - .3, this.bronze, s * (W / 2 - .1), h + .07, 0)
    }
    // Exit doorway dressing: stone surround, open bronze doors, the
    // lit street vista beyond, EXIT sign. Walking into it leaves.
    const dz = D / 2
    for (const s of [-1, 1]) {
      this.box(.55, 4.9, .8, this.stonePlain, s * 2.45, 2.45, dz)
      const door = this.box(1.9, 4.3, .12, this.bronze, s * 2.9, 2.15, dz - .9,
        {ry: s * .95})
      this.box(1.5, 2.6, .06, this.glassDay, s * 2.9, 2.9, dz - .9, {ry: s * .95})
      void door
    }
    this.box(5.6, .6, .85, this.stonePlain, 0, 4.95, dz)
    this.plane(4.4, 4.6, basic(0xffffff, {map: vistaTex(this.spec.id)}),
      0, 2.3, dz + .55, {ry: Math.PI})
    this.plane(3.4, .55, material(0xffffff, {
      map: signTex('Exit · ' + this.spec.short, '#14181f', this.spec.accentCss),
      emissive: 0x888888, rough: .6}), 0, 5.65, dz - .45, {ry: Math.PI})
    // Entry vestibule runner.
    this.box(4.6, .05, 7, material(0x7a2430, {map: pbrTex('carpet', 'color', 2, 3),
      rough: .96}), 0, .06, dz - 3.6)
  }
  column(x, z, h, r = .55, mat = null) {
    mat ??= this.stonePlain
    this.box(r * 2.7, .5, r * 2.7, this.stoneDark, x, .25, z, {collide: [r * 2.4, h, r * 2.4]})
    this.cyl(r * 1.25, .35, mat, x, .68, z)
    this.cyl(r, h - 1.7, mat, x, .85 + (h - 1.7) / 2, z)
    this.cyl(r * 1.3, .4, mat, x, h - .65, z)
    this.box(r * 2.6, .45, r * 2.6, mat, x, h - .22, z)
  }
  pilaster(x, z, h, ry = 0, mat = null) {
    mat ??= this.stonePlain
    const along = Math.abs(Math.sin(ry)) > .5
    this.box(along ? .35 : 1.5, h, along ? 1.5 : .35, mat, x, h / 2, z)
    this.box(along ? .5 : 1.9, .6, along ? 1.9 : .5, this.stoneDark, x, .3, z)
    this.box(along ? .5 : 1.9, .55, along ? 1.9 : .5, mat, x, h - .28, z)
  }
  // Tall arched window with stone surround, mullions and sill, on a
  // wall plane. ry rotates it to face into the room.
  archedWindow(x, y, z, w, h, ry = 0, glass = null) {
    glass ??= this.glassDay
    const nx = Math.sin(ry), nz = Math.cos(ry) // into-room normal
    this.arch(w + .7, h + .7, this.stoneDark, x - nx * .06, y, z - nz * .06, ry)
    this.arch(w, h, glass, x, y, z, ry)
    const along = Math.abs(Math.sin(ry)) > .5
    for (let i = -1; i <= 1; i++) {
      const off = i * w / 4
      this.box(along ? .09 : .12, h - w / 2, along ? .12 : .09, this.bronze,
        x + (along ? 0 : off) + nx * .05, y - w / 4, z + (along ? off : 0) + nz * .05)
    }
    for (let i = 0; i < 4; i++) {
      const yy = y - h / 2 + (i + 1) * (h - w / 2) / 4.5
      this.box(along ? .09 : w, .12, along ? w : .09, this.bronze,
        x + nx * .05, yy, z + nz * .05)
    }
    this.box(along ? .5 : w + .9, .22, along ? w + .9 : .5, this.stonePlain,
      x + nx * .18, y - h / 2 - .1, z + nz * .18)
  }
  chandelier(x, z, dropY, r = 1.5) {
    this.cyl(.035, 3.2, this.darkMetal, x, dropY + 1.6, z, {geo: GEO.cylLow})
    this.box(r * 2, .14, r * 2, this.brass, x, dropY, z, {geo: GEO.torus, rx: Math.PI / 2})
    this.box(r * 1.3, .12, r * 1.3, this.brass, x, dropY + .55, z,
      {geo: GEO.torus, rx: Math.PI / 2})
    const n = 10
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2
      const bx = x + Math.cos(a) * r * .88, bz = z + Math.sin(a) * r * .88
      this.cyl(.045, .34, this.brass, bx, dropY + .2, bz, {geo: GEO.cylLow})
      this.box(.17, .17, .17, this.bulb, bx, dropY + .46, bz, {geo: GEO.sphere})
    }
    this.box(.34, .5, .34, this.bulb, x, dropY - .42, z, {geo: GEO.sphere})
    this.lights.push({x: this.cx + x, y: this.floorY + dropY, z: this.cz + z,
      dist: 42, decay: 1.5})
  }
  sconce(x, y, z, ry = 0) {
    const nx = Math.sin(ry), nz = Math.cos(ry)
    this.box(.16, .8, .16, this.brass, x, y, z)
    this.box(.34, .5, .34, this.bulb, x + nx * .3, y + .18, z + nz * .3,
      {geo: GEO.cone})
  }
  bench(x, z, ry = 0, len = 4.2) {
    const along = Math.abs(Math.sin(ry)) > .5
    this.box(along ? 1.05 : len, .16, along ? len : 1.05, this.oakMid, x, .62, z,
      {collide: [along ? 1.15 : len, .75, along ? len : 1.15], tag: 'prop'})
    this.box(along ? .14 : len, .85, along ? len : .14, this.oakMid,
      x - Math.sin(ry) * .48, 1.05, z - Math.cos(ry) * .48)
    for (const s of [-1, 1])
      this.box(along ? .9 : .18, .62, along ? .18 : .9, this.darkMetal,
        x + (along ? 0 : s * (len / 2 - .3)), .31,
        z + (along ? s * (len / 2 - .3) : 0))
  }
  planter(x, z, s = 1) {
    this.cyl(.62 * s, .8 * s, this.bronze, x, .4 * s, z,
      {collide: [1.15 * s, .85 * s, 1.15 * s], tag: 'prop'})
    this.cyl(.07, .8 * s, this.oakDark, x, 1.1 * s, z, {geo: GEO.cylLow})
    for (let i = 0; i < 3; i++)
      this.box(1.15 * s, 1.05 * s, 1.15 * s,
        material(i % 2 ? 0x2e6b3e : 0x3a7d4a, {rough: .96}),
        x + (i - 1) * .34 * s, (1.85 + (i === 1 ? .34 : 0)) * s, z, {geo: GEO.sphere})
  }
  // Straight stair run climbing toward -z (or +z with dir), with
  // balustrade. Returns the top height.
  stairs(x, z0, width, steps, rise, run, dir = -1, mat = null) {
    mat ??= this.stonePlain
    for (let i = 0; i < steps; i++) {
      const top = (i + 1) * rise
      this.box(width, top, run + .06, mat, x, top / 2, z0 + dir * (i + .5) * run,
        {collide: [width, top, run + .1]})
    }
    for (const s of [-1, 1]) {
      const bx = x + s * (width / 2 - .12)
      for (let i = 0; i < steps; i += 2)
        this.cyl(.05, 1.0, this.bronze, bx, (i + 1) * rise + .5,
          z0 + dir * (i + .5) * run, {geo: GEO.cylLow})
      const len = Math.hypot(steps * run, steps * rise)
      this.box(.1, .1, len, this.bronze, bx, steps * rise / 2 + 1.02,
        z0 + dir * steps * run / 2, {rx: dir * Math.atan2(steps * rise, steps * run)})
    }
    return steps * rise
  }
  signPlane(text, sub, w, x, y, z, ry = 0) {
    this.plane(w, w * .156, material(0xffffff, {
      map: signTex(text, '#1c1a16', '#e8c87a', sub), emissive: 0x777777, rough: .55}),
      x, y, z, {ry})
  }
}

// ---- Grand Central: the main concourse ------------------------------
function buildGrandCentral(r) {
  const {W, D, H} = r.spec
  r.shell({floor: r.terrazzo, wall: r.stone, ceil: null, wallH: 15,
    wainscot: {mat: r.marbleWall, h: 3.2}})
  // Floor inlay: dark marble border + brass strips + centre medallion.
  const inlay = r.blackMarble
  for (const s of [-1, 1]) {
    r.box(W - 6, .05, 1.1, inlay, 0, .05, s * (D / 2 - 3.4))
    r.box(1.1, .05, D - 6, inlay, s * (W / 2 - 3.4), .05, 0)
    r.box(W - 10, .05, .22, r.brass, 0, .06, s * (D / 2 - 5.2))
  }
  r.cyl(4.6, .06, inlay, 0, .05, 0)
  r.cyl(3.9, .07, r.marbleFloor, 0, .06, 0)
  // Barrel vault with the celestial ceiling. Springing at y=14,
  // crown at H; segmented panels follow the arc across the depth.
  const R = 20.5, cy = H - R
  const vaultMat = material(0xffffff, {map: constellationTex(),
    emissive: 0x9fc8c0, emissiveIntensity: .38, rough: .9, side: T.DoubleSide})
  const segs = 17, aMax = Math.asin((D / 2) / R)
  for (let i = 0; i < segs; i++) {
    const a = -aMax + (i + .5) * 2 * aMax / segs
    const chord = 2 * R * Math.sin(aMax / segs) + .12
    r.box(W + 1.2, .35, chord, vaultMat, 0, cy + R * Math.cos(a), R * Math.sin(a),
      {rx: a, collide: [W, .4, chord]})
  }
  // Gilt ribs across the vault.
  for (let i = -4; i <= 4; i++) {
    const x = i * 9.4
    for (let j = 0; j < segs; j++) {
      const a = -aMax + (j + .5) * 2 * aMax / segs
      r.box(.4, .3, 2 * R * Math.sin(aMax / segs) + .1, r.brass,
        x, cy + R * Math.cos(a) - .28, R * Math.sin(a), {rx: a})
    }
  }
  // End walls: three great arched windows each (east/west), stone
  // piers between, lunette band above.
  for (const s of [-1, 1]) {
    for (const z of [-12.5, 0, 12.5])
      r.archedWindow(s * (W / 2 - .12), 15.5, z, 7.6, 19, s > 0 ? -Math.PI / 2 : Math.PI / 2)
    for (const z of [-18.6, -6.25, 6.25, 18.6])
      r.pilaster(s * (W / 2 - .35), z, 25, Math.PI / 2)
    r.box(.5, 1.1, D - 2, r.stoneDark, s * (W / 2 - .3), 25.6, 0)
    // Grand staircase to a balcony landing under the windows.
    const top = r.stairs(s * (W / 2 - 7.5), 0, 11, 12, .5, .62, s > 0 ? 1 : -1)
    void top
  }
  // Balcony landings the stairs reach (walkable, railed).
  for (const s of [-1, 1]) {
    r.box(7.6, .5, 13, r.stonePlain, s * (W / 2 - 3.8), 5.75, 0,
      {collide: [7.6, .55, 13]})
    r.box(7.6, 5.5, .5, r.stone, s * (W / 2 - 3.8), 2.75, -6.25, {collide: true})
    r.box(7.6, 5.5, .5, r.stone, s * (W / 2 - 3.8), 2.75, 6.25, {collide: true})
    for (let i = 0; i < 9; i++)
      r.cyl(.05, 1.05, r.bronze, s * (W / 2 - 7.4), 6.5, -5.6 + i * 1.4, {geo: GEO.cylLow})
    r.box(.1, .1, 12.4, r.bronze, s * (W / 2 - 7.4), 7.05, 0)
    // Ticket windows under the balcony: brass grilles, marble counter.
    for (const z of [-4, 0, 4]) {
      r.plane(2.6, 2.2, material(0x2a2118, {emissive: 0xcc9944, rough: .5}),
        s * (W / 2 - .62), 2.6, z, {ry: s > 0 ? -Math.PI / 2 : Math.PI / 2})
      for (let i = -2; i <= 2; i++)
        r.box(.06, 2.2, .06, r.brass, s * (W / 2 - .7), 2.6, z + i * .5)
    }
    r.signPlane('Tickets', '', 6, s * (W / 2 - .7), 4.6, 0,
      s > 0 ? -Math.PI / 2 : Math.PI / 2)
  }
  // Long walls: arched windows high, pilasters, departure boards,
  // passage arches at floor level.
  for (const s of [-1, 1]) {
    const z = s * (D / 2 - .12), ry = s > 0 ? Math.PI : 0
    for (const x of [-32, -21, -10.5, 10.5, 21, 32])
      r.archedWindow(x, 16.5, z, 6.4, 13, ry)
    for (const x of [-37.5, -26.5, -15.75, -5.25, 5.25, 15.75, 26.5, 37.5])
      r.pilaster(x, s * (D / 2 - .35), 23, 0)
    r.box(W - 4, 1.0, .5, r.stoneDark, 0, 23.4, s * (D / 2 - .3))
    for (const x of [-26, 26]) {
      r.arch(7, 8.5, basic(0x3a2c1c), x, 4.25, s * (D / 2 - .1), ry)
      r.arch(7.8, 9.3, r.stoneDark, x, 4.65, s * (D / 2 - .04), ry)
      r.signPlane(s > 0 ? 'To Trains' : 'Subway · Shuttle', '', 6.4,
        x, 9.9, s * (D / 2 - .5), ry)
    }
  }
  // Departure boards flanking the centre, on the north wall.
  const boards = [
    ['DEPARTURES', [['10:42', 'HARLEM-125 ST', 'ON TIME'], ['10:55', 'WHITE PLAINS', 'TRACK 21'],
      ['11:07', 'STAMFORD', 'TRACK 14'], ['11:18', 'POUGHKEEPSIE', 'ON TIME'],
      ['11:30', 'NEW HAVEN', 'TRACK 8']]],
    ['ARRIVALS', [['10:38', 'SOUTHEAST', 'ARRIVED'], ['10:51', 'CROTON-HARMON', 'TRACK 19'],
      ['11:03', 'BRIDGEPORT', 'ON TIME'], ['11:16', 'NORTH WHITE PLNS', 'TRACK 11'],
      ['11:29', 'WASSAIC', 'ON TIME']]],
  ]
  boards.forEach(([title, rows], i) => {
    const x = i ? 15.75 : -15.75
    r.box(10.4, 4.1, .35, r.darkMetal, x, 7.6, -(D / 2 - .45), {collide: [10.4, 4.1, .4]})
    r.plane(9.8, 3.7, material(0xffffff, {map: boardTex(title, rows),
      emissive: 0xbbbbbb, rough: .5}), x, 7.6, -(D / 2 - .85))
  })
  // The information booth and its four-faced opal clock.
  r.cyl(3.1, 1.12, r.marbleWall, 0, .56, 0, {collide: [5.6, 1.2, 5.6], tag: 'prop'})
  r.cyl(3.35, .16, r.bronze, 0, 1.2, 0)
  r.cyl(2.2, 1.5, r.oakDark, 0, 2.0, 0, {collide: [3.6, 1.6, 3.6], tag: 'prop'})
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2
    r.plane(1.15, 1.05, basic(0xffe9c0), Math.cos(a) * 2.24, 2.05, Math.sin(a) * 2.24,
      {ry: Math.atan2(Math.cos(a), Math.sin(a))})
    r.box(.1, 1.5, .1, r.brass, Math.cos(a + .39) * 2.24, 2.0, Math.sin(a + .39) * 2.24)
  }
  r.cyl(2.5, .22, r.bronze, 0, 2.86, 0)
  r.cyl(.32, 1.1, r.brass, 0, 3.5, 0)
  r.box(1.7, 1.7, 1.7, r.brass, 0, 4.85, 0, {collide: [1.7, 1.7, 1.7], tag: 'prop'})
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2
    r.plane(1.42, 1.42, material(0xffffff, {map: clockTex(), emissive: 0xdddddd,
      rough: .4}), Math.sin(a) * .87, 4.85, Math.cos(a) * .87, {ry: a})
    // Hands at 10:09, as the photographs always show.
    r.box(.07, .52, .04, r.darkMetal, Math.sin(a) * .9, 5.02, Math.cos(a) * .9,
      {ry: a, rz: .0})
    r.box(.05, .66, .04, r.darkMetal, Math.sin(a) * .9 + Math.cos(a) * .14, 4.92,
      Math.cos(a) * .9 - Math.sin(a) * .14, {ry: a, rz: -.5})
  }
  r.box(.5, .5, .5, r.brass, 0, 5.95, 0, {geo: GEO.sphere})
  r.signPlane('Information', '', 4.6, 0, 3.32, 2.62, 0)
  // Benches, planters, flag, chandeliers.
  for (const x of [-24, -13, 13, 24]) for (const z of [-9.5, 9.5])
    r.bench(x, z, 0, 6.4)
  for (const x of [-34, -18, 18, 34]) for (const z of [-15.5, 15.5])
    r.planter(x, z, 1.15)
  r.plane(4.6, 6.9, material(0xffffff, {map: flagTex(), rough: .9, side: T.DoubleSide}),
    0, 11.2, -(D / 2 - 2.3))
  r.cyl(.06, 5.0, r.brass, 0, 14.75, -(D / 2 - 2.3), {rz: Math.PI / 2, geo: GEO.cylLow})
  for (const x of [-28, -14, 0, 14, 28]) r.chandelier(x, 0, 19.5, 1.7)
  for (const x of [-21, 21]) for (const z of [-11, 11]) r.chandelier(x, z, 17.5, 1.25)
  r.waypoints = [[-30, 0], [-16, -8], [-8, 7], [8, -7], [16, 8], [30, 0],
    [0, 12], [0, -12], [-24, 13], [24, -13]]
  r.inspection = [3.6, 1.45, 2.6]
}

// ---- NYPL: Rose Main Reading Room -----------------------------------
function buildNypl(r) {
  const {W, D, H} = r.spec
  r.shell({floor: r.woodFloor, wall: r.stone, ceil: null,
    wainscot: {mat: r.oak, h: 3.4}})
  // Coffered ceiling with mural panels and gilt beams.
  const ceilMat = material(0xe8dcc0, {rough: .9})
  r.box(W + 1.2, .5, D + 1.2, ceilMat, 0, H + .25, 0, {collide: true})
  for (let i = 0; i <= 10; i++)
    r.box(.55, .55, D - 1, r.oakDark, -W / 2 + 2 + i * (W - 4) / 10, H - .28, 0)
  for (const z of [-D / 4, 0, D / 4])
    r.box(W - 2, .55, .55, r.oakDark, 0, H - .28, z)
  const mural = material(0xffffff, {map: muralTex('empire'),
    emissive: 0x666666, rough: .9})
  for (let i = 0; i < 5; i++)
    r.plane(11, D / 2 - 3.4, mural, -32 + i * 16, H - .04, 0, {rx: Math.PI / 2})
  // North wall: the great arched windows over the stacks.
  for (let i = 0; i < 9; i++) {
    const x = -38 + i * 9.5
    r.archedWindow(x, 10.6, -(D / 2 - .12), 5.6, 10.5, 0)
    r.pilaster(x + 4.75, -(D / 2 - .35), 15.5, 0)
  }
  r.box(W - 4, .9, .5, r.stoneDark, 0, 15.9, -(D / 2 - .3))
  // Book stacks: two storeys on the north and south walls with a
  // railed gallery, ends too. Shelves are oak frames + book rows.
  const booksMat = len => material(0xffffff, {map: booksTex(Math.max(2, Math.round(len / 5)), 2), rough: .92})
  const stackRun = (x, z, len, ry) => {
    const along = Math.abs(Math.sin(ry)) > .5
    const nx = Math.sin(ry), nz = Math.cos(ry)
    for (const level of [0, 1]) {
      const y0 = level * 2.85
      r.box(along ? .85 : len, 2.7, along ? len : .85, r.oakDark,
        x, y0 + 1.35, z, {collide: [along ? .95 : len, 2.7, along ? len : .95], tag: 'prop'})
      r.plane(len - .5, 2.35, booksMat(len), x + nx * .46, y0 + 1.35, z + nz * .46, {ry})
      r.box(along ? 1.0 : len, .24, along ? len : 1.0, r.oakMid, x, y0 + 2.82, z)
    }
    // Gallery walkway + rail at the upper level.
    r.box(along ? 1.7 : len, .24, along ? len : 1.7, r.oakMid,
      x + nx * 1.25, 2.95, z + nz * 1.25, {collide: [along ? 1.7 : len, .3, along ? len : 1.7]})
    for (let i = 0; i <= Math.floor(len / 2.2); i++) {
      const off = -len / 2 + i * 2.2
      r.cyl(.045, 1.0, r.bronze, x + nx * 2.0 + (along ? 0 : off), 3.58,
        z + nz * 2.0 + (along ? off : 0), {geo: GEO.cylLow})
    }
    r.box(along ? .1 : len, .1, along ? len : .1, r.bronze,
      x + nx * 2.0, 4.11, z + nz * 2.0)
  }
  stackRun(0, -(D / 2 - .75), W - 8, 0)
  // South stacks split around the entry doorway.
  stackRun(-24, D / 2 - .75, 36, Math.PI)
  stackRun(24, D / 2 - .75, 36, Math.PI)
  stackRun(-(W / 2 - .75), 0, D - 6, Math.PI / 2)
  stackRun(W / 2 - .75, 0, D - 6, -Math.PI / 2)
  // South wall windows above the stacks.
  for (let i = 0; i < 9; i++) {
    const x = -38 + i * 9.5
    if (Math.abs(x) < 5) continue
    r.archedWindow(x, 13.4, D / 2 - .12, 4.6, 6.4, Math.PI, r.glassCool)
  }
  // Centre bookcase spine dividing the two halves of the room, with
  // the delivery desk in the middle (as in the real room).
  for (const s of [-1, 1]) {
    r.box(30, 2.5, 1.1, r.oakDark, s * 21.5, 1.25, 0, {collide: [30, 2.5, 1.2], tag: 'prop'})
    r.plane(29.4, 2.1, booksMat(30), s * 21.5, 1.25, .58)
    r.plane(29.4, 2.1, booksMat(30), s * 21.5, 1.25, -.58, {ry: Math.PI})
    r.box(30.4, .16, 1.4, r.oakMid, s * 21.5, 2.58, 0)
  }
  r.box(9, 1.15, 2.6, r.oakDark, 0, .58, 0, {collide: [9, 1.2, 2.7], tag: 'prop'})
  r.box(9.5, .12, 3.0, r.marbleWall, 0, 1.22, 0)
  r.signPlane('Book Delivery', '', 5.4, 0, 2.1, 1.42, 0)
  for (const x of [-3, 0, 3]) {
    r.cyl(.05, .8, r.brass, x, 1.65, 0, {geo: GEO.cylLow})
    r.box(.62, .34, .62, r.greenShade, x, 2.12, 0, {geo: GEO.cone})
  }
  // Reading tables: long oak tables, brass lamps with green shades,
  // chairs both sides, book stacks and open books.
  const chair = (x, z, ry) => {
    r.box(.56, .08, .54, r.oakMid, x, .48, z, {ry})
    r.box(.56, .72, .07, r.oakMid, x - Math.sin(ry) * .26, .88, z - Math.cos(ry) * .26, {ry})
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      r.box(.06, .48, .06, r.oakDark,
        x + Math.cos(ry) * sx * .22 + Math.sin(ry) * sz * .21, .24,
        z - Math.sin(ry) * sx * .22 + Math.cos(ry) * sz * .21)
  }
  const tableRow = (cx, cz) => {
    r.box(13.5, .14, 2.3, r.oakMid, cx, .8, cz, {collide: [13.5, .85, 2.35], tag: 'prop'})
    r.box(13.1, .1, 1.9, material(0x2e4a3a, {rough: .92}), cx, .9, cz)
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      r.box(.22, .78, .22, r.oakDark, cx + sx * 6.3, .39, cz + sz * .95)
    for (let i = 0; i < 4; i++) {
      const x = cx - 4.9 + i * 3.27
      r.cyl(.16, .07, r.brass, x, .99, cz, {geo: GEO.cylLow})
      r.cyl(.04, .62, r.brass, x, 1.32, cz, {geo: GEO.cylLow})
      r.box(.78, .4, .5, r.greenShade, x, 1.72, cz, {geo: GEO.cone})
      r.box(.2, .14, .2, r.bulb, x, 1.56, cz, {geo: GEO.sphere})
      // Open book + stack beside each lamp.
      r.box(.62, .05, .44, material(0xf2ead2, {rough: .95}), x + .85, .98, cz + .55,
        {ry: (i % 2 ? .3 : -.24)})
      r.box(.4, .16, .3, material([0x9c3d38, 0x335270, 0x347b79, 0xc08a3e][i],
        {rough: .9}), x - .9, 1.03, cz - .5, {ry: i * .2})
    }
    for (let i = 0; i < 6; i++) {
      const x = cx - 5.6 + i * 2.24
      chair(x, cz + 1.75, Math.PI)
      chair(x + 1.1, cz - 1.75, 0)
    }
  }
  for (const cx of [-24.5, 24.5]) for (const cz of [-6.4, 6.4]) tableRow(cx, cz)
  // Rolling ladders against the stacks, globe, card catalogue.
  for (const x of [-30, 30]) {
    for (const s of [-1, 1])
      r.box(.09, 5.4, .09, r.oakMid, x + s * .55, 2.7, -(D / 2 - 2.6), {rx: .16})
    for (let i = 0; i < 8; i++)
      r.box(1.15, .07, .07, r.oakMid, x, .6 + i * .62, -(D / 2 - 2.6) + (i * .62) * .16)
  }
  r.cyl(.09, 1.15, r.oakDark, -8.5, .58, 6.4, {geo: GEO.cylLow})
  r.box(1.05, 1.05, 1.05, material(0x8fb8cc, {rough: .55}), -8.5, 1.72, 6.4,
    {geo: GEO.sphere, rz: .41})
  r.box(1.3, .07, 1.3, r.brass, -8.5, 1.72, 6.4, {geo: GEO.torus, rz: .41})
  r.cyl(.42, .1, r.oakDark, -8.5, .05, 6.4, {geo: GEO.cylLow})
  r.box(4.6, 1.5, 1.0, r.oakDark, 8.5, .75, -6.4, {collide: [4.6, 1.55, 1.05], tag: 'prop'})
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++)
    r.box(.46, .36, .05, r.oakMid, 6.55 + i * .56, .38 + j * .44, -5.87)
  for (const x of [-33, -16.5, 0, 16.5, 33]) r.chandelier(x, 0, H - 3.4, 1.45)
  for (const x of [-24.5, 24.5]) for (const z of [-6.4, 6.4])
    r.lights.push({x: r.cx + x, y: r.floorY + 3.4, z: r.cz + z, dist: 30, decay: 1.6})
  r.waypoints = [[-34, 0], [-18, -3.4], [-8, 3.6], [8, -3.6], [18, 3.4], [34, 0],
    [0, 8.6], [0, -8.6], [-38, 8], [38, -8]]
  r.inspection = [0, 1.5, 2.4]
}

// ---- Deco lobbies (Empire / Chrysler / Flatiron) --------------------
// Shared bones: marble hall, elevator banks on both long walls,
// directory, benches, planters, chandeliers, mural ceiling; each
// building's own materials and motifs dress it.
function decoLobby(r, kind) {
  const {W, D, H} = r.spec
  const empire = kind === 'empire', chrysler = kind === 'chrysler'
  const wall = empire ? r.marbleWall : chrysler ? r.blackMarble
    : material(0xffffff, {map: ashlarTex('#ecd9b4', '#b89a6e', 8, 3), rough: .9})
  const floor = empire ? r.marbleFloor : chrysler ? r.terrazzo
    : pbrMaterial('diamondTile', 6, 5, {tint: 0xe8d8ba, rough: .42})
  r.shell({floor, wall, ceil: null,
    wainscot: {mat: empire ? r.blackMarble : chrysler ? r.marbleWall : r.oak, h: 2.6}})
  // Floor medallion + border inlay (triangles at the Chrysler).
  r.cyl(4.2, .06, empire ? r.blackMarble : r.brass, 0, .05, 0)
  r.cyl(3.5, .07, floor, 0, .06, 0)
  if (chrysler) for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2
    r.box(1.15, .06, 1.15, r.brass, Math.cos(a) * 5.6, .05, Math.sin(a) * 5.6,
      {ry: a + Math.PI / 4})
  }
  for (const s of [-1, 1]) {
    r.box(W - 5, .05, .9, empire ? r.blackMarble : r.brass, 0, .05, s * (D / 2 - 2.8))
    r.box(.9, .05, D - 5, empire ? r.blackMarble : r.brass, s * (W / 2 - 2.8), .05, 0)
  }
  // Ceiling: mural field, stepped coffers, gilt beams.
  r.box(W + 1.2, .5, D + 1.2, material(0xe8dcc0, {rough: .9}), 0, H + .25, 0,
    {collide: true})
  if (kind !== 'flatiron')
    r.plane(W - 9, D - 8, material(0xffffff, {map: muralTex(kind),
      emissive: 0x777777, rough: .9}), 0, H - .05, 0, {rx: Math.PI / 2})
  else
    r.plane(W - 8, D - 8, material(0xf0e2c4, {rough: .92}), 0, H - .05, 0,
      {rx: Math.PI / 2})
  for (let i = 0; i <= 6; i++)
    r.box(.5, .6, D - 2, empire || chrysler ? r.bronze : r.oakDark,
      -W / 2 + 2.5 + i * (W - 5) / 6, H - .3, 0)
  for (const z of [-D / 4, D / 4])
    r.box(W - 3, .6, .5, empire || chrysler ? r.bronze : r.oakDark, 0, H - .3, z)
  // Columns down both sides with deco capitals.
  const colMat = empire ? material(0xe8dcc2, {rough: .42}) : chrysler ? material(0x3c3840, {rough: .32, metal: .15}) : r.stonePlain
  const nCol = Math.max(3, Math.floor(W / 11))
  for (let i = 0; i < nCol; i++) {
    const x = -W / 2 + 6 + i * (W - 12) / (nCol - 1)
    for (const s of [-1, 1]) {
      r.column(x, s * (D / 2 - 4.6), H - .6, .52, colMat)
      if (chrysler && i < nCol - 1) { // amber onyx panels between columns
        const px = x + (W - 12) / (nCol - 1) / 2
        if (s < 0 && Math.abs(px) < 11) continue // mural owns the north centre
        r.box(2.7, 4.9, .18, r.bronze, px, 4.7, s * (D / 2 - .16))
        r.plane(2.3, 4.5, material(0xffc98a, {emissive: 0xdd8a3a,
          emissiveIntensity: .7, rough: .4}), px, 4.7, s * (D / 2 - .28),
          {ry: s > 0 ? Math.PI : 0})
        r.box(1.0, 1.0, .16, r.brass, px, 7.9, s * (D / 2 - .24), {rz: Math.PI / 4})
      }
    }
  }
  // Elevator banks on the long walls.
  const liftTex = liftDoorTex(chrysler ? 'chrysler' : 'empire')
  const liftMat = material(0xffffff, {map: liftTex, rough: .42, metal: .35})
  const nLift = empire ? 5 : 4
  for (const s of [-1, 1]) {
    const z = s * (D / 2 - .2), ry = s > 0 ? Math.PI : 0
    for (let i = 0; i < nLift; i++) {
      const x = (i - (nLift - 1) / 2) * 6.4
      if (Math.abs(x) < 3.4 && s > 0) continue // keep the entry axis clear
      if (s < 0 && Math.abs(x) < 10.5) continue // set piece owns the north centre
      r.box(3.1, 4.6, .5, empire ? r.blackMarble : r.bronze, x, 2.3, z,
        {collide: [3.1, 4.6, .55]})
      r.plane(2.3, 4.1, liftMat, x, 2.08, z - s * .28, {ry})
      // Indicator dial + sconces.
      r.cyl(.42, .1, r.brass, x, 4.95, z - s * .3, {rx: Math.PI / 2, geo: GEO.cylLow})
      r.plane(.66, .66, material(0xffffff, {map: clockTex(), emissive: 0x999999}),
        x, 4.95, z - s * .37, {ry})
      for (const sx of [-1, 1]) r.sconce(x + sx * 2.1, 3.6, z - s * .35, ry)
    }
    if (s > 0) r.signPlane(empire ? 'Elevators' : chrysler ? 'Lifts' : 'Elevator',
      '', 5.6, W / 4, 6.1, s * (D / 2 - .55), ry)
  }
  // Far (north) end wall: the set piece per building.
  const nz = -(D / 2 - .25)
  if (empire) {
    r.box(17, 8.6, .45, r.bronze, 0, 5.6, nz, {collide: [17, 8.6, .5]})
    r.plane(16.2, 7.9, material(0xffffff, {map: reliefTex(), rough: .38, metal: .55}),
      0, 5.6, nz + .26)
    r.signPlane('Empire State', 'Fifth Avenue Lobby', 11, 0, 10.9, nz + .3, 0)
    for (const x of [-13.5, 13.5]) r.archedWindow(x, 7.6, nz + .1, 4.6, 9.5, 0)
  } else if (chrysler) {
    r.plane(15, 7.6, material(0xffffff, {map: muralTex('chrysler'),
      emissive: 0x666666, rough: .85}), 0, 6.2, nz + .28)
    r.box(15.6, 8.2, .35, r.bronze, 0, 6.2, nz, {collide: [15.6, 8.2, .4]})
    r.signPlane('Chrysler Building', 'Lexington Avenue', 11, 0, 11.2, nz + .3, 0)
    for (const x of [-12.5, 12.5]) {
      r.plane(3.6, 6.4, material(0xffc98a, {emissive: 0xdd8a3a,
        emissiveIntensity: .8, rough: .4}), x, 5.4, nz + .15)
      r.box(1.5, 1.5, .3, r.brass, x, 9.6, nz + .15, {rz: Math.PI / 4})
    }
  } else {
    // Flatiron: prow window bay (curved glass), framed photographs,
    // brass mailbox wall.
    for (let i = -2; i <= 2; i++) {
      const a = i * .34
      const px = Math.sin(a) * 7.6, pz = nz + 3 - Math.cos(a) * 1.5
      r.plane(3.1, 8.6, basic(0xd8e4ea), px, 5.6, pz, {ry: a})
      r.box(.24, 9.4, .24, r.bronze, Math.sin(a + .17) * 7.6, 5.4,
        nz + 3 - Math.cos(a + .17) * 1.5)
      for (const my of [2.6, 5.6, 8.6])
        r.box(3.1, .16, .12, r.bronze, px, my, pz + .08, {ry: a})
      r.box(.14, 8.6, .12, r.bronze, px, 5.6, pz + .08, {ry: a})
    }
    r.box(16.5, .7, .6, r.stoneDark, 0, 10.35, nz + 1.6)
    r.box(16.5, .8, .6, r.stoneDark, 0, .4, nz + 1.6, {collide: [16.5, .85, .65]})
    r.signPlane('Flatiron Building', '1902', 10, 0, 11.5, nz + .4, 0)
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      const x = s * (12.6 + i * 0), z = -4 + i * 9
      r.box(.18, 2.5, 3.6, r.oakDark, s * (W / 2 - .3), 4.4, z)
      r.plane(3.3, 2.2, material(0xffffff, {map: photoTex(i + (s > 0 ? 2 : 0)),
        rough: .85}), s * (W / 2 - .42), 4.4, z, {ry: s > 0 ? -Math.PI / 2 : Math.PI / 2})
      void x
    }
    // Mailboxes: brass grid on the east wall.
    r.box(.4, 3.2, 7.5, r.bronze, W / 2 - .45, 2.2, 8.5, {collide: [.45, 3.2, 7.5], tag: 'prop'})
    for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++)
      r.box(.08, .62, .6, r.brass, W / 2 - .68, 1.05 + j * .76, 5.15 + i * .72)
  }
  // Directory, concierge desk, benches, planters, rope queue.
  const dirLines = empire
    ? ['OBSERVATORY · 86', 'LOBBY SHOPS', 'OFFICES A–M', 'OFFICES N–Z', 'SECURITY DESK']
    : chrysler
      ? ['CLOUD CLUB · 66', 'OFFICES A–M', 'OFFICES N–Z', 'LEXINGTON ARCADE', 'SECURITY']
      : ['OFFICES · 2–22', 'PROW STUDIO', 'MAIL ROOM', 'SUPERINTENDENT', 'SECURITY']
  r.box(.35, 4.4, 2.9, r.bronze, -(W / 2 - .5), 2.6, 0, {collide: [.4, 4.4, 2.9], tag: 'prop'})
  r.plane(2.5, 3.9, material(0xffffff, {
    map: directoryTex('DIRECTORY', dirLines), emissive: 0x555555, rough: .6}),
    -(W / 2 - .72), 2.6, 0, {ry: Math.PI / 2})
  r.box(6.4, 1.12, 1.7, empire ? r.blackMarble : r.oakDark, 0, .56, D / 2 - 6.4,
    {collide: [6.4, 1.15, 1.75], tag: 'prop'})
  r.box(6.8, .12, 2.0, r.marbleWall, 0, 1.18, D / 2 - 6.4)
  r.signPlane(empire ? 'Observatory Tickets' : 'Concierge', '', 4.8, 0, 1.75,
    D / 2 - 7.32, Math.PI)
  for (const x of [-2.2, 2.2]) {
    r.cyl(.05, .7, r.brass, x, 1.6, D / 2 - 6.4, {geo: GEO.cylLow})
    r.box(.55, .36, .55, r.greenShade, x, 2.05, D / 2 - 6.4, {geo: GEO.cone})
  }
  for (const x of [-W / 4 - 2, W / 4 + 2]) for (const z of [-D / 4, D / 4 - 2])
    r.bench(x, z, 0, 4.6)
  for (const x of [-W / 2 + 4, W / 2 - 4]) for (const z of [-D / 2 + 4, D / 2 - 4])
    r.planter(x, z, 1.05)
  // Velvet rope queue to the desk.
  for (const x of [-4.4, -1.5, 1.5, 4.4]) {
    r.cyl(.3, .08, r.brass, x, .04, D / 2 - 9.6, {geo: GEO.cylLow})
    r.cyl(.045, 1.0, r.brass, x, .54, D / 2 - 9.6, {geo: GEO.cylLow})
    r.box(.15, .15, .15, r.brass, x, 1.1, D / 2 - 9.6, {geo: GEO.sphere})
  }
  for (const x of [-2.95, 0, 2.95])
    r.box(2.9, .09, .09, material(0x7a2430, {rough: .95}), x, .96, D / 2 - 9.6,
      {rz: x === 0 ? 0 : (x < 0 ? -.06 : .06)})
  const nCh = empire ? 4 : 3
  for (let i = 0; i < nCh; i++)
    r.chandelier(-W / 2 + 8 + i * (W - 16) / (nCh - 1), 0, H - 3.6, 1.35)
  r.waypoints = [[-W / 2 + 8, 0], [-W / 4, -D / 4], [0, -D / 4], [W / 4, D / 4 - 3],
    [W / 2 - 8, 0], [0, D / 4], [-W / 4, D / 4 - 3], [W / 4, -D / 4]]
  r.inspection = [2.6, 1.5, D / 2 - 6.4]
}
const BUILDERS = {
  'grand-central': buildGrandCentral,
  'nypl': buildNypl,
  'empire-state': r => decoLobby(r, 'empire'),
  'chrysler': r => decoLobby(r, 'chrysler'),
  'flatiron': r => decoLobby(r, 'flatiron'),
}

// ---- street porch ----------------------------------------------------
// Local frame: threshold at the origin, outward is +z, facade behind
// at z=-1.4. The group is rotated to the door's outward normal.
function buildPorch(spec, site, nextId) {
  const group = new T.Group()
  const [dx, dz] = site.door, [ox, oz] = site.dir
  const doorY = site.doorY ?? STREET_Y
  group.position.set(dx, doorY, dz)
  group.rotation.y = Math.atan2(ox, oz)
  const colliders = []
  const solid = (x, y, z, w, h, d) => {
    // Rotate the local offset into world; cardinal dirs swap w/d.
    const c = Math.cos(group.rotation.y), s = Math.sin(group.rotation.y)
    colliders.push({id: nextId(), x: dx + x * c + z * s, y: doorY + y,
      z: dz - x * s + z * c, w: Math.abs(s) > .5 ? d : w, h,
      d: Math.abs(s) > .5 ? w : d, yaw: 0, vx: 0, vy: 0, vz: 0,
      tag: 'building', grip: true, roof: true})
  }
  const box = (w, h, d, mat, x, y, z, opts = {}) => {
    const m = mesh(opts.geo ?? GEO.box, w, h, d, mat, x, y, z, opts)
    group.add(m)
    if (opts.collide) solid(x, y, z, w, h, d)
    return m
  }
  const stone = material(0xffffff, {map: ashlarTex('#e3d5b8', '#b3a07c', 4, 2), rough: .92})
  const stonePlain = material(0xe2d4b4, {rough: .9})
  const bronze = material(0x6e4f2a, {rough: .42, metal: .72})
  const brass = material(0xc9a227, {rough: .32, metal: .82})
  const darkMetal = material(0x2b2f36, {rough: .45, metal: .6})
  const bulb = material(0xffe2b0, {emissive: 0xffc978, rough: .4})
  // Pavement apron + steps up to the threshold.
  box(17, .18, 10.5, pbrMaterial('paving', 3, 2, {tint: 0xcfc8bc}), 0, .02, 3.4,
    {collide: true})
  for (let i = 0; i < 3; i++)
    box(9 - i * 1.2, .16, 1.0, stonePlain, 0, .1 + i * .13, 2.6 - i * .85,
      {collide: true})
  // Door surround: pilasters, entablature with the name, canopy.
  for (const s of [-1, 1]) {
    box(1.1, 6.4, 1.1, stone, s * 3.4, 3.2, -.4, {collide: true})
    box(1.5, .7, 1.5, stonePlain, s * 3.4, .35, -.4)
    box(1.5, .6, 1.5, stonePlain, s * 3.4, 6.15, -.4)
    // Open bronze doors with glazed panels, swung outward.
    box(2.0, 4.6, .14, bronze, s * 3.1, 2.45, .75, {ry: s * 1.05})
    box(1.55, 2.7, .08, basic(0xf4e3bc), s * 3.1, 3.25, .75, {ry: s * 1.05})
    box(.5, .08, .08, brass, s * 2.35, 2.3, 1.35, {ry: s * 1.05})
    // Lanterns flanking the door.
    box(.2, .55, .2, darkMetal, s * 4.35, 4.3, .35)
    box(.15, .34, .15, bulb, s * 4.35, 4.28, .35)
  }
  box(9.6, 1.15, 1.3, stone, 0, 6.95, -.4)
  const namePlane = mesh(GEO.plane, 8.8, 1.02, 1, material(0xffffff, {
    map: signTex(spec.name, '#1c1a16', '#e8c87a', spec.room),
    emissive: 0x777777, rough: .55}), 0, 6.95, .28)
  group.add(namePlane)
  // Canopy on brass rods (the Deco lobbies) / flat portico slab.
  box(8.6, .18, 3.4, spec.id === 'grand-central' || spec.id === 'nypl'
    ? stonePlain : bronze, 0, 5.85, 1.15)
  box(8.7, .34, .16, brass, 0, 5.72, 2.82)
  for (const s of [-1, 1])
    box(.07, .07, 3.6, brass, s * 3.9, 6.45, 1.15, {rx: .42, geo: GEO.cylLow})
  // The lit reveal: the room glimpsed through the doorway.
  const reveal = mesh(GEO.plane, 5.6, 5.4, 1,
    basic(0xffffff, {map: vistaTex(spec.id)}), 0, 2.7, -1.25)
  group.add(reveal)
  box(5.9, .35, .3, bronze, 0, 5.55, -1.2)
  // Planters + flag/banner poles where the real building has them.
  for (const s of [-1, 1]) {
    box(1.15, .85, 1.15, bronze, s * 5.6, .55, 2.2, {geo: GEO.cyl, collide: true})
    box(1.25, 1.1, 1.25, material(0x2e6b3e, {rough: .96}), s * 5.6, 1.65, 2.2,
      {geo: GEO.sphere})
  }
  if (spec.id === 'nypl' || spec.id === 'grand-central')
    for (const s of [-1, 1]) {
      box(.09, 9.5, .09, darkMetal, s * 7.4, 4.75, 3.6, {geo: GEO.cylLow})
      const flag = mesh(GEO.plane, 2.6, 1.7, 1, material(0xffffff, {
        map: flagTex(), rough: .9, side: T.DoubleSide}), s * 7.4 + 1.32, 8.4, 3.6)
      group.add(flag)
    }
  // Entry guide: glowing frame, chevron, label, light beam.
  const guide = new T.Group()
  const guideMat = new T.MeshBasicMaterial({color: spec.accent, transparent: true,
    opacity: .92, depthWrite: false})
  const chevrons = []
  const gbox = (w, h, d, x, y, z) => {
    const m = mesh(GEO.box, w, h, d, guideMat, x, y, z)
    m.renderOrder = 9; guide.add(m); return m
  }
  for (const s of [-1, 1]) gbox(.18, 5.6, .5, s * 2.95, 2.8, .1)
  gbox(6.1, .2, .5, 0, 5.68, .1)
  const chev = mesh(GEO.cone, 1.15, 1.35, 1.15, guideMat, 0, 7.9, 1.6, {rx: Math.PI})
  chev.renderOrder = 9; guide.add(chev); chevrons.push({mesh: chev, y: 7.9})
  const enterLabel = label('Enter · ' + spec.room, spec.accentCss, 13)
  enterLabel.position.set(0, 9.3, 1.6)
  if (enterLabel.material) { enterLabel.material.depthTest = false; enterLabel.renderOrder = 11 }
  guide.add(enterLabel)
  const beam = new T.Mesh(GEO.cyl, new T.MeshBasicMaterial({color: spec.accent,
    transparent: true, opacity: .13, blending: T.AdditiveBlending,
    depthWrite: false, side: T.DoubleSide}))
  beam.scale.set(.7, 13, .7); beam.position.set(0, 6.5, 1.2)
  beam.frustumCulled = false; guide.add(beam)
  guide.visible = false
  group.add(guide)
  mergeStatic(group, new Set([guide]))
  return {group, guide, chevrons, colliders,
    light: {x: dx + ox * 2, y: doorY + 4.6, z: dz + oz * 2, dist: 26, decay: 1.6}}
}

export async function createInteriors(ctx, {motor, respawn, settings = null,
  tick = async () => {}}) {
  const city = ctx?.island ? 'manhattan' : 'sunset'
  const buildings = []
  let idCounter = 920000
  const nextId = () => idCounter++
  for (const spec of LANDMARK_INTERIORS) {
    const site = spec[city]
    const [cx, cz] = site.centre
    const doorY = site.doorY ?? STREET_Y
    const room = new Room(spec, cx, cz, CELL_Y, nextId)
    BUILDERS[spec.id](room)
    // Sourced-slice colliders (static, chunk-independent). Pods get
    // a perimeter with a 3 m door gap on their local +z face.
    for (const p of SLICE_PLACEMENTS[spec.id] ?? []) {
      if (p.collide) {
        const [w, h, d] = p.collide
        room.solid(p.x, h / 2, p.z, w, h, d, p.ry, 'prop')
      } else if (p.pod) {
        const w = p.dim[0] * p.s, h = p.dim[1] * (p.sy ?? p.s),
          d = p.dim[2] * p.s, t = .3, gap = 3
        const wall = (lx, lz, lw, ld) => {
          const c = Math.cos(p.ry), sn = Math.sin(p.ry)
          room.solid(p.x + lx * c + lz * sn, h / 2,
            p.z - lx * sn + lz * c, lw, h, ld, p.ry, 'prop')
        }
        wall(0, -d / 2, w, t)
        for (const s of [-1, 1]) {
          wall(s * w / 2, 0, t, d)
          const seg = (w - gap) / 2
          wall(s * (gap / 2 + seg / 2), d / 2, seg, t)
        }
      }
    }
    const sliceGroup = new T.Group()
    room.group.add(sliceGroup)
    // Residents wandering the room (only animated while occupied).
    const npcs = Array.from({length: spec.residents}, (_, k) => {
      const fig = makeFigure({detailed: !ctx.low, seed: 700 + k * 613 +
        spec.W * 7})
      const wp = room.waypoints[k % room.waypoints.length]
      fig.group.position.set(cx + wp[0], CELL_Y, cz + wp[1])
      room.group.add(fig.group)
      return {...fig, target: null, wait: k * 1.3, stride: k * 2.4,
        speed: .95 + (k % 3) * .18, yaw: k * 2.1}
    })
    mergeStatic(room.group, new Set(npcs.map(n => n.group)))
    room.group.visible = false
    ctx.scene.add(room.group)
    const porch = buildPorch(spec, site, nextId)
    ctx.scene.add(porch.group)
    const entry = {
      streetDoor: {x: site.door[0], y: doorY, z: site.door[1]},
      door: {x: site.door[0], y: doorY, z: site.door[1]},
      inspection: {x: cx + room.inspection[0], y: CELL_Y + room.inspection[1],
        z: cz + room.inspection[2]},
    }
    buildings.push({
      id: spec.id, type: spec.name, name: spec.name, short: spec.short,
      room: spec.room, role: spec.room,
      group: room.group, sliceGroup, porch: porch.group, guide: porch.guide,
      chevrons: porch.chevrons, colliders: [...room.colliders, ...porch.colliders],
      cellColliders: room.colliders, porchColliders: porch.colliders,
      centre: {x: cx, z: cz}, floorY: CELL_Y, W: spec.W, D: spec.D, H: spec.H,
      cell: {cx, cz, floorY: CELL_Y, W: spec.W, D: spec.D, H: spec.H},
      entry, street: {...entry.streetDoor},
      exit: {x: cx, y: CELL_Y, z: cz + spec.D / 2 - 1.0},
      arrive: {x: cx, y: CELL_Y + .12, z: cz + spec.D / 2 - 3.4},
      leave: {x: site.door[0] + site.dir[0] * 4.6, y: doorY + .12,
        z: site.door[1] + site.dir[1] * 4.6},
      outYaw: Math.atan2(site.dir[0], site.dir[1]),
      lights: room.lights, porchLight: porch.light,
      npcs, waypoints: room.waypoints, armed: true, inside: false,
    })
    await tick('interior:' + spec.name)
  }

  // ---- Sourced slices (lazy) -------------------------------------
  // One chunk for all five rooms; loaded when the player first
  // nears a street door or is inside a cell, never at boot. The
  // hand-built rooms are complete without it.
  let sliceState = 'idle', slicePromise = null
  const sliceStats = {}
  function loadSlices() {
    if (slicePromise) return slicePromise
    sliceState = 'loading'
    slicePromise = import('./interior-assets.js').then(async mod => {
      const bin = atob(mod.INTERIOR_ASSETS_GLB)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const scene = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(bytes.buffer, '')).scene
      scene.updateMatrixWorld(true)
      const inv = new T.Matrix4().copy(scene.matrixWorld).invert()
      // Templates per slice: three sanitises node names (dots are
      // stripped), so match by known slice-name prefix, longest
      // first. Geometry/material are shared across placements.
      const names = Object.keys(mod.INTERIOR_ASSET_STATS.slices)
        .sort((a, b) => b.length - a.length)
      const templates = {}
      for (const node of scene.children) {
        const key = names.find(n => node.name === n ||
          node.name.startsWith(n))
        if (!key) continue
        node.traverse(o => {
          if (!o.isMesh) return
          o.frustumCulled = false
          for (const m of Array.isArray(o.material)
              ? o.material : [o.material]) {
            if (!m) continue
            m.metalness = Math.min(m.metalness ?? 0, .35)
            if (/glass/i.test(m.name)) {
              m.transparent = true; m.opacity = .34
              m.roughness = .12; m.depthWrite = false
            }
          }
          ;(templates[key] ??= []).push({geometry: o.geometry,
            material: o.material,
            matrix: new T.Matrix4().multiplyMatrices(inv, o.matrixWorld)})
        })
      }
      const decode = s => {
        const b = atob(s), u = new Uint8Array(b.length)
        for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i)
        return u
      }
      for (const b of buildings) {
        for (const p of SLICE_PLACEMENTS[b.id] ?? []) {
          const holder = new T.Group()
          holder.position.set(b.cell.cx + p.x, CELL_Y, b.cell.cz + p.z)
          holder.rotation.y = p.ry
          holder.scale.set(p.s, p.sy ?? p.s, p.s)
          if (p.slice === 'palau') {
            const pos = new Float32Array(decode(mod.PALAU_POINTS.pos).buffer)
            const col = decode(mod.PALAU_POINTS.col)
            const colF = new Float32Array(col.length)
            col.forEach((v, i) => { colF[i] = v / 255 })
            const geo = new T.BufferGeometry()
            geo.setAttribute('position', new T.BufferAttribute(pos, 3))
            geo.setAttribute('color', new T.BufferAttribute(colF, 3))
            const pts = new T.Points(geo, new T.PointsMaterial({
              size: .15, vertexColors: true, sizeAttenuation: true,
              transparent: true, opacity: .92}))
            pts.frustumCulled = false
            holder.add(pts)
            // Plinth + credit plaque (CC-BY-4.0 attribution in game).
            const plinth = new T.Mesh(GEO.box,
              material(0x2b2f36, {rough: .5, metal: .3}))
            plinth.scale.set(p.dim[0] + .8, .35, p.dim[2] + .8)
            plinth.position.y = -.05
            plinth.frustumCulled = false
            holder.add(plinth)
            const plaque = new T.Mesh(GEO.plane, material(0xffffff, {
              map: signTex('Palau Moja · Saló del Vigatà',
                '#14181f', '#ffd27a', 'Hall scan by Giravolt · CC-BY-4.0'),
              emissive: 0x888888, rough: .6}))
            plaque.scale.set(7.5, 1.17, 1)
            plaque.position.set(0, 1.15, p.dim[2] / 2 + .55)
            plaque.frustumCulled = false
            holder.add(plaque)
          } else {
            for (const t of templates[p.slice] ?? []) {
              const mesh = new T.Mesh(t.geometry, t.material)
              mesh.applyMatrix4(t.matrix)
              mesh.frustumCulled = false
              holder.add(mesh)
            }
          }
          b.sliceGroup.add(holder)
        }
      }
      Object.assign(sliceStats, mod.INTERIOR_ASSET_STATS)
      sliceState = 'ready'
    }).catch(err => {
      sliceState = 'failed'
      console.warn('interior slices failed to load', err)
    })
    return slicePromise
  }

  // Fixed light pool: intensity/position only, never visible toggles.
  const lightPool = Array.from({length: 6}, () => {
    const light = new T.PointLight(0xffe2b0, 0, 42, 1.5)
    ctx.scene.add(light); return light
  })
  // Threshold fade.
  let fade = null
  if (typeof document !== 'undefined') {
    fade = document.createElement('div')
    fade.id = 'landmark-interior-fade'
    fade.style.cssText = 'position:fixed;inset:0;z-index:8;background:#0a0806;' +
      'opacity:0;pointer-events:none;transition:opacity .16s'
    document.body.append(fade)
  }
  const guide = createEntryGuide(MAP_ENTRY_LEGEND)
  let elapsed = 0, legendAt = 0, cooldown = 0
  const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t

  function cross(b, entering) {
    cooldown = 1.6
    b.armed = false
    if (fade) {
      fade.style.opacity = 1
      setTimeout(() => { fade.style.opacity = 0 }, 190)
    }
    if (entering) respawn([b.arrive.x, b.arrive.y, b.arrive.z], Math.PI)
    else respawn([b.leave.x, b.leave.y, b.leave.z], b.outYaw)
  }

  function step(dt, player, action, input, lamp = 0) {
    elapsed += dt; cooldown -= dt
    const lod = ctx.quality?.detail ?? 1
    const desiredLights = []
    for (const b of buildings) {
      const c = b.cell
      const inside = Math.abs(player.x - c.cx) < c.W / 2 + 2 &&
        Math.abs(player.z - c.cz) < c.D / 2 + 2 &&
        player.y > c.floorY - 3 && player.y < c.floorY + c.H + 3
      b.inside = inside
      b.group.visible = inside
      const doorDist = Math.hypot(player.x - b.entry.streetDoor.x,
        player.z - b.entry.streetDoor.z)
      const streetLevel = Math.abs(player.y - b.entry.streetDoor.y) < 9
      if (sliceState === 'idle' && (inside ||
          (streetLevel && doorDist < 70))) loadSlices()
      b.porch.visible = doorDist < INTERIOR_LOD.porch * lod && streetLevel
      b.guide.visible = doorDist < INTERIOR_LOD.marker && streetLevel && !inside
      if (b.guide.visible)
        for (const ch of b.chevrons)
          ch.mesh.position.y = ch.y + Math.sin(elapsed * 3) * .22
      if (inside) {
        // Nearest room lights fill the pool.
        const sorted = [...b.lights].sort((p, q) =>
          Math.hypot(p.x - player.x, p.z - player.z) -
          Math.hypot(q.x - player.x, q.z - player.z))
        for (const place of sorted.slice(0, 6))
          desiredLights.push({place, intensity: 26 + 30 * lamp})
        // Residents wander only while the room is occupied.
        for (const npc of b.npcs) {
          npc.setDetail(Math.hypot(player.x - npc.group.position.x,
            player.z - npc.group.position.z) < INTERIOR_LOD.npcDetail)
          const pos = npc.group.position
          if (!npc.target || npc.wait > 0) {
            npc.wait -= dt
            poseFigure(npc, 'idle', elapsed * .9 + npc.stride)
            if (npc.wait <= 0) {
              const [dx, dz] = b.waypoints[Math.floor(Math.random() * b.waypoints.length)]
              npc.target = {x: c.cx + dx, z: c.cz + dz}
            }
          } else {
            const dx = npc.target.x - pos.x, dz = npc.target.z - pos.z
            const d = Math.hypot(dx, dz)
            if (d < .4) { npc.target = null; npc.wait = 1.8 + Math.random() * 3.4 }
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
        // Exit: walk into the south doorway (armed once the player
        // has moved away from it after arriving).
        const exitDist = Math.hypot(player.x - b.exit.x, player.z - b.exit.z)
        if (exitDist > 6) b.armed = true
        if (cooldown <= 0 && b.armed && exitDist < 1.7 &&
            Math.abs(player.y - c.floorY) < 3) cross(b, false)
      } else if (streetLevel) {
        if (doorDist > 7) b.armed = true
        if (doorDist < 30)
          desiredLights.push({place: b.porchLight, intensity: 10 + 26 * lamp})
        // Enter: walk through the doorway into the reveal.
        if (cooldown <= 0 && b.armed && doorDist < 1.9 &&
            Math.abs(player.y - b.entry.streetDoor.y) < 3.5) cross(b, true)
      }
    }
    const state = guideState(buildings, player)
    if (state && state.dist < 65) guide.toastOnce()
    guide.prompt(state)
    if (elapsed - legendAt > .3) {
      legendAt = elapsed
      guide.mapLegend(typeof document !== 'undefined' &&
        !!document.querySelector('#atlas-title')?.getClientRects().length)
    }
    lightPool.forEach((light, i) => {
      const want = desiredLights[i]
      if (!want) { light.intensity = 0; return }
      light.position.set(want.place.x, want.place.y, want.place.z)
      light.distance = want.place.dist; light.decay = want.place.decay
      light.intensity = want.intensity
    })
  }
  function shapes(player) {
    const out = []
    for (const b of buildings) {
      if (!player) { out.push(...b.colliders); continue }
      const c = b.cell
      const inCell = Math.abs(player.x - c.cx) < c.W / 2 + 14 &&
        Math.abs(player.z - c.cz) < c.D / 2 + 14 &&
        player.y > c.floorY - 8 && player.y < c.floorY + c.H + 8
      if (inCell) out.push(...b.cellColliders)
      if (Math.hypot(player.x - b.entry.streetDoor.x,
          player.z - b.entry.streetDoor.z) < 60 &&
          Math.abs(player.y - b.entry.streetDoor.y) < 14)
        out.push(...b.porchColliders)
    }
    return out
  }
  const inspection = createInspectionObjects(ctx, buildings.map(b => ({
    name: b.name, ...b.entry.inspection})), settings)
  const stepWithInspection = (dt, player, action, input, lamp) => {
    step(dt, player, action, input, lamp)
    return inspection.step(dt, player, input)
  }
  return {step: stepWithInspection, shapes, buildings, inspection, city,
    loadSlices, sliceStats,
    get sliceState() { return sliceState },
    get slicesReady() { return slicePromise }}
}

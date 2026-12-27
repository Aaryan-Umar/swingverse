import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {makeFigure, poseFigure, envTexture} from './npc-figure.js'
import {createEntryGuide} from '../hud.js'
import {adoptKTX2,cloneAdopted,withKTX2} from '../render/ktx2.js'
import {MAP_ENTRY_LEGEND, STREET_Y} from '../map-places.js'
export {STREET_Y}
import {createInspectionObjects} from './inspection.js'
import {rigLight} from '../render/light-rig.js'
import {releaseStatic} from '../render/release.js'
import {warmGroup} from '../load.js'

// Five explorable landmark interiors, replacing the ten generic
// rooftop buildings: Grand Central Terminal's main concourse, the
// NYPL Rose Main Reading Room, and the Empire State / Chrysler /
// Flatiron lobbies. Each is modelled on the real room (concourse
// vault + constellation ceiling + arched windows + four-faced clock
// over the information booth; reading-room oak tables, brass lamps
// and two-storey stacks; Art Deco marble, aluminium and onyx
// lobbies) with the repo's sourced CC0 PBR sets (Poly Haven /
// ambientCG in art/textures/, colour+normal+roughness) on the big
// surfaces and canvas-painted detail (murals, departure boards,
// clock faces, directories) where a texture set cannot.
//
// SEAMLESS, NO TELEPORT: every room is built at real ground-floor
// level inside its building's actual footprint, scaled to fit that
// footprint (see each spec's W/D and per-city `room` centre /
// `footprint`). The room's front wall IS the facade: stone piers,
// full-height glazed bays you can see the lit interior, residents
// and props through from the sidewalk, and one open doorway with
// no door leaf, fade, respawn or cell crossing — you walk in off
// the pavement and back out the same gap, collision walls with a
// door gap the whole way. In Sunset City landmarks.js hollows each
// explorable base to match (perimeter shell + upper mass, no solid
// ground-floor block). In Manhattan the rooms sit inside the native
// island footprints at the same facades, and the island landmarks
// (src/island/landmarks/: grand, bryant's library, empire, chrysler,
// flatiron) cut their shells and colliders to match — hollow ground
// floor to the room's front height, upper mass retained.
// Flatiron's wedge is too narrow at the prow for a rectangular
// lobby, so its room tapers toward the prow and a glazed entry
// gallery runs from the prow door to the room's doorway.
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
// Lobby After Hours pod in Chrysler, Library Hall bookcase/end/
// arch bays and the vintage living-room lounge in NYPL (vintage
// again in Flatiron), and the Palau Moja hall scan as a point-cloud
// exhibit in Grand Central. Metro station slices from the same
// chunk dress the subway (subway.js). File 15 is byte-identical to
// the train interior (file 0, already shipped); Fab Bank Interior
// + Unity Japan Office are library-only, no files. Slices load
// only near a room; colliders are static and present whether or
// not the chunk has landed.
//
// Perf: static geometry merged per material. A room is visible
// from the sidewalk, so it cannot hide until entered: whole-room
// distance culling instead (drawn inside INTERIOR_LOD.room, culled
// beyond), porches past 170 m, entry markers past 95 m, a fixed
// pool of point lights (never toggled visible — that recompiled
// every lit material and froze the game), residents only animated
// while a player is near enough to see them through the glass.

// Deprecated: interiors used to sit in a cell at CELL_Y. They are
// at street level now; kept only so old imports do not break.
export const CELL_Y = STREET_Y
export const INTERIOR_LOD = {room: 260, porch: 170, marker: 95, npcDetail: 55}
// LOD hysteresis, as landmarks.js detailVisible already does for
// skyline detail: the room/porch/marker ranges were bare thresholds,
// so a player swinging or hovering with their distance oscillating
// a few metres about 260/170/95 m toggled the whole room (47-61
// geometries), porch or guide marker on and off every crossing
// (measured: 9 toggles in 10 s under a +-3 m, 0.5 Hz oscillation).
// Approaching still shows at exactly the range above -- first sight
// and its warming budget are unchanged -- and only leaving holds
// for a 6% band (15.6/10.2/5.7 m) before culling, tighter than the
// skyline's 15% because a room is far more geometry than ornament.
// Pure, for tests.
export const INTERIOR_LOD_HYSTERESIS = .06
export function interiorLodVisible(dist, range, wasVisible) {
  return dist < range * (wasVisible ? 1 + INTERIOR_LOD_HYSTERESIS : 1)
}

// Placement specs per city. `centre` is the landmark centre,
// `room` the interior's centre at ground-floor level inside the
// footprint (its front wall's outer face sits on the facade line),
// `door` the threshold point on the sidewalk/terrace in front of
// the open doorway, `dir` the outward normal (the player walks
// against it to enter; the room is rotated so its local +z, the
// door wall, faces `dir`), `doorY` the floor/threshold height
// (the library terrace sits above the street), `footprint` the
// building's ground footprint the room must stay inside (rect, or
// polygon for the Flatiron wedge), `gallery` a glazed entry
// corridor from the door to the room (Flatiron prow only).
// W/D/H are the room's metres, scaled to fit both cities'
// footprints: Grand Central's concourse depth is the terminal
// block's 34 m, the reading room fits the library block's depth
// against its Fifth Avenue front, the Deco lobbies fit their
// podium/base, Flatiron tapers (front width = W * taper).
export const LANDMARK_INTERIORS = [
  {id: 'grand-central', name: 'Grand Central Terminal', short: 'Grand Central',
    room: 'Main Concourse', accent: 0xd9a441, accentCss: '#ffd27a',
    W: 84, D: 32, H: 30, residents: 7,
    sunset: {centre: [175, -750], room: [175, -749.6], door: [175, -731], dir: [0, 1],
      footprint: {minX: 116, maxX: 234, minZ: -767, maxZ: -733}},
    manhattan: {centre: [761, 396], room: [734.6, 396], door: [714, 396], dir: [-1, 0],
      footprint: {minX: 718, maxX: 805, minZ: 350, maxZ: 442}}},
  {id: 'nypl', name: 'New York Public Library', short: 'NYPL',
    room: 'Rose Main Reading Room', accent: 0x2e6b4f, accentCss: '#7fe0b2',
    W: 88, D: 27, H: 17, residents: 6,
    sunset: {centre: [-430, -745], room: [-430, -742.1], door: [-430, -719], dir: [0, 1],
      doorY: STREET_Y + 1.8,
      footprint: {minX: -486, maxX: -374, minZ: -762, maxZ: -728}},
    manhattan: {centre: [603, 0], room: [603, 26.6], door: [603, 52], dir: [0, 1],
      doorY: STREET_Y + 1.8,
      footprint: {minX: 544, maxX: 662, minZ: -41, maxZ: 46.9}}},
  {id: 'empire-state', name: 'Empire State Building', short: 'Empire State',
    room: 'Art Deco Lobby', accent: 0xc9a227, accentCss: '#f5d67b',
    W: 58, D: 30, H: 16, residents: 5,
    sunset: {centre: [575, -1200], room: [575, -1178.6], door: [575, -1161], dir: [0, 1],
      footprint: {minX: 519, maxX: 631, minZ: -1237, maxZ: -1163}},
    manhattan: {centre: [1, 4], room: [14.4, 4], door: [33, 4], dir: [1, 0],
      footprint: {minX: -28, maxX: 30, minZ: -60, maxZ: 68}}},
  {id: 'chrysler', name: 'Chrysler Building', short: 'Chrysler',
    room: 'Lobby', accent: 0xb08d57, accentCss: '#ffcf8a',
    W: 46, D: 30, H: 15, residents: 5,
    sunset: {centre: [1000, -1230], room: [1000, -1214.6], door: [1000, -1197], dir: [0, 1],
      footprint: {minX: 969, maxX: 1031, minZ: -1261, maxZ: -1199}},
    manhattan: {centre: [731, 595], room: [716.6, 595], door: [698, 595], dir: [-1, 0],
      footprint: {minX: 701, maxX: 762, minZ: 564, maxZ: 626}}},
  {id: 'flatiron', name: 'Flatiron Building', short: 'Flatiron',
    room: 'Lobby', accent: 0x9a5a40, accentCss: '#ffb08a',
    W: 22, D: 34, H: 13, taper: .4, residents: 4,
    sunset: {centre: [-170, -855], room: [-170, -852], door: [-170, -814], dir: [0, 1],
      gallery: true,
      footprint: {polygon: [[-204, -897], [-136, -897], [-157, -837],
        [-165, -821], [-170, -817], [-175, -821], [-183, -837]]}},
    manhattan: {centre: [-878, 112], room: [-880, 107.2], door: [-847, 99],
      dir: [0.970, -0.241], gallery: true,
      footprint: {polygon: [[-852.3, 98.8], [-845.1, 98.8], [-844.5, 99.5],
        [-844.8, 100.3], [-851, 102.8], [-853.4, 105.5], [-903.2, 126.5],
        [-904.8, 126.2], [-906.1, 125.1], [-906.5, 123.5], [-906.3, 100.7],
        [-905.6, 98.9], [-904.4, 98], [-903, 97.6], [-854, 97.9]]}}},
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
    {slice: 'palau', x: 0, z: -11, ry: 0, s: .62, dim: [11, 14.3, 10.88]},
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
    {slice: 'vintageLounge', x: 0, z: -6, ry: 0, s: 1,
      dim: [5.67, 2.36, 6.11], collide: [5.67, 1.1, 6.11]},
    {slice: 'londonPillar', x: -4.5, z: -12, ry: 0, s: .8, sy: .55,
      dim: [1.15, 9.81, 2.31], collide: [.92, 5.4, 1.85]},
    {slice: 'londonPillar', x: 4.5, z: -12, ry: 0, s: .8, sy: .55,
      dim: [1.15, 9.81, 2.31], collide: [.92, 5.4, 1.85]},
  ],
}

// World -> room-local coordinates (local +z is the door wall,
// facing out of the facade). Pure; shared by guideState/step/tests.
export function roomLocal(cell, player) {
  const dx = player.x - cell.cx, dz = player.z - cell.cz
  const c = Math.cos(cell.yaw ?? 0), sn = Math.sin(cell.yaw ?? 0)
  return {u: dx * c - dz * sn, v: dx * sn + dz * c}
}
export function roomWorld(cell, u, v) {
  const c = Math.cos(cell.yaw ?? 0), sn = Math.sin(cell.yaw ?? 0)
  return {x: cell.cx + u * c + v * sn, z: cell.cz - u * sn + v * c}
}

// The Flatiron's glazed entry gallery (room.gallery: 5.6 m wide,
// local z = D/2 .. D/2 + galleryLen, roof at floorY + 5.42) is
// already through the prow street door, so standing in it is
// inside, not "near the door". The far end is the door plane
// itself (galleryLen is derived from the door's local v), so the
// sidewalk just outside stays outside; the width cap keeps a
// player beside the glass from counting as in. Pure.
export function inEntryGallery(b, player) {
  const c = b.cell
  if (!(b.galleryLen > 0)) return false
  const {u, v} = roomLocal(c, player)
  return Math.abs(u) < 2.8 && v > c.D / 2 - 1 &&
    v < c.D / 2 + b.galleryLen &&
    player.y > c.floorY - 2 && player.y < c.floorY + 6
}

// Where a player standing at `player` is relative to the landmarks:
// inside a room (real ground floor, walked in through the doorway),
// at its doorway, at a street door, or near one. Pure over building
// records; the HUD wording lives in hud.js.
export function guideState(buildings, player) {
  let best = null
  // The compass end the doorway is at, from the exit point inside to
  // the leave point on the sidewalk (+x east, +z south, as the
  // island frame and the Sunset skyline both read): Manhattan's
  // doors face west, south and east, Sunset's all south.
  const exitDir = b => {
    if (!b.leave || !b.exit) return undefined
    const dx = b.leave.x - b.exit.x, dz = b.leave.z - b.exit.z
    if (!dx && !dz) return undefined
    const names = ['east', 'south-east', 'south', 'south-west',
      'west', 'north-west', 'north', 'north-east']
    const sector = Math.round(Math.atan2(dz, dx) / (Math.PI / 4))
    return names[((sector % 8) + 8) % 8]
  }
  const consider = (rank, kind, b, dist) => {
    if (!best || rank < best.rank || (rank === best.rank && dist < best.dist))
      best = {rank, kind, name: b.name, room: b.room, dist, nearDist: dist,
        exitDir: exitDir(b)}
  }
  for (const b of buildings) {
    const c = b.cell
    const {u, v} = roomLocal(c, player)
    const inside = (Math.abs(u) < c.W / 2 + 1 && v < c.D / 2 + 1 &&
      v > -c.D / 2 - 1 &&
      player.y > c.floorY - 2 && player.y < c.floorY + c.H + 2) ||
      inEntryGallery(b, player)
    if (inside) {
      // A gallery building's way out is the prow street door at the
      // gallery's far end, not b.exit (the room doorway into the
      // lobby): measuring to b.exit told a player who had just
      // walked the gallery into the lobby to leave for the sidewalk.
      const exitAt = b.galleryLen > 0 ? b.entry.streetDoor : b.exit
      const exitDist = Math.hypot(player.x - exitAt.x, player.z - exitAt.z)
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
  marble: {color: new URL('../../art/textures/polyhaven-marble-tiles/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-marble-tiles/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-marble-tiles/roughness.ktx2', import.meta.url).href},
  terrazzo: {color: new URL('../../art/textures/polyhaven-terrazzo-tiles/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-terrazzo-tiles/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-terrazzo-tiles/roughness.ktx2', import.meta.url).href},
  woodFloor: {color: new URL('../../art/textures/polyhaven-wooden-floor-02/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/polyhaven-wooden-floor-02/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/polyhaven-wooden-floor-02/roughness.ktx2', import.meta.url).href},
  concrete: {color: new URL('../../art/textures/megascans-smooth-concrete/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/megascans-smooth-concrete/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/megascans-smooth-concrete/roughness.ktx2', import.meta.url).href},
  paving: {color: new URL('../../art/textures/megascans-asphalt/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/megascans-asphalt/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/megascans-asphalt/roughness.ktx2', import.meta.url).href},
  diamondTile: {color: new URL('../../art/textures/megascans-subway-tiles/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/megascans-subway-tiles/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/megascans-subway-tiles/roughness.ktx2', import.meta.url).href},
  carpet: {color: new URL('../../art/textures/ambientcg-carpet016/color.ktx2', import.meta.url).href, normal: new URL('../../art/textures/ambientcg-carpet016/normal.ktx2', import.meta.url).href, roughness: new URL('../../art/textures/ambientcg-carpet016/roughness.ktx2', import.meta.url).href},
}
const pbrCache = new Map()
// Roots whose PBR images drop their CPU copy once uploaded; the image
// arrives after the rooms are registered, so loading re-registers them
// (render/release.js, idempotent).
let releaseRoots = []
// The PBR sets are ~4.4 MB of KTX2 for rooms that draw only inside
// INTERIOR_LOD.room (260 m) of their centre and porches inside
// 170 m, yet they were fetched as the rooms were built, before the
// first frame, from a spawn over a kilometre from the nearest
// Sunset door. The placeholder textures are registered at build
// and adopted in place (cloneAdopted families included) once the
// player first comes within PBR_RANGE of a door: 900 m is a long
// swing's warning before any room or porch can draw, so nothing
// visible changes. Pure, for tests.
export const INTERIOR_PBR_RANGE = 900
export const interiorPbrDue = doorDist => doorDist < INTERIOR_PBR_RANGE
// A room group is invisible until INTERIOR_LOD.room, so the loading
// prime (render/finish.js primeAsync, compileAsync over visible
// objects) never compiled or uploaded it: the frame that first showed
// a room paid every program, texture and geometry buffer at once
// (47-61 geometries, 2.2-4.7 MB of attributes a room, measured).
// Warming starts this far before the room can draw — a few seconds of
// swing — and runs in idle slices (load.js warmGroup), so first sight
// is left with nothing to send. Pure, for tests.
export const INTERIOR_WARM_MARGIN = 160
export const interiorWarmDue = (centreDist, lod = 1) =>
  centreDist < INTERIOR_LOD.room * lod + INTERIOR_WARM_MARGIN
let pbrStarted = false
const pbrPending = []
function loadPbrTex(tex,set,map) {
  adoptKTX2(tex,PBR[set][map],{srgb:map==='color',repeat:true,anisotropy:8})
    .then(ok=>{ if(!ok)new T.TextureLoader().load(
      PBR[set][map].replace(/\.ktx2$/,'.webp'),t=>{tex.image=t.image;tex.needsUpdate=true})
      for (const root of releaseRoots) releaseStatic(root, {geometry:false}) })
}
function startPbr() {
  if (pbrStarted) return
  pbrStarted = true
  for (const pending of pbrPending.splice(0)) loadPbrTex(...pending)
}
function pbrTex(set, map, rx, ry) {
  if (typeof document === 'undefined') return null
  const baseKey = `${set}/${map}`, key = `${baseKey}/${rx}/${ry}`
  if (!pbrCache.has(baseKey)) {
    const tex = new T.Texture()
    pbrCache.set(baseKey, tex)
    // A set first asked for after the trigger (none today: every
    // material is built with its room) loads at once, as before.
    if (pbrStarted) loadPbrTex(tex,set,map)
    else pbrPending.push([tex,set,map])
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 8
    if (map === 'color') tex.colorSpace = T.SRGBColorSpace
  }
  if (!pbrCache.has(key)) {
    // Clone shares the source, so three uploads one GPU texture for
    // every repeat instead of one copy per repeat.
    const tex = cloneAdopted(pbrCache.get(baseKey))
    tex.repeat.set(rx, ry); tex.needsUpdate = true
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
  const baseKey = key.replace(/\/\d+\/\d+$/, '')
  if (!texCache.has(baseKey)) {
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    draw(canvas.getContext('2d'), w, h)
    const tex = new T.CanvasTexture(canvas)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 8
    tex.colorSpace = T.SRGBColorSpace
    texCache.set(baseKey, tex)
  }
  if (!texCache.has(key)) { const tex = texCache.get(baseKey).clone(); tex.repeat.set(rx, ry); tex.needsUpdate = true; texCache.set(key, tex) }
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
      g.fillStyle = 'rgba(255,252,240,.28)'; g.fillRect(x + 3, y + 3, 122, 3)
      g.fillRect(x + 3, y + 3, 3, h / rows - 6)
      g.fillStyle = 'rgba(30,24,16,.30)'
      g.fillRect(x + 3, y + h / rows - 6, 122, 3)
      g.fillRect(x + 122, y + 3, 3, h / rows - 6)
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
    g.strokeStyle = 'rgba(255,214,160,.30)'; g.lineWidth = 3
    g.beginPath(); g.moveTo(x + 28, h - 28); g.lineTo(x + 28, 28)
    g.lineTo(x + 228, 28); g.stroke()
    g.beginPath(); g.moveTo(x + 54, h - 54); g.lineTo(x + 54, 54)
    g.lineTo(x + 202, 54); g.stroke()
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
      if (rand() < .06) { x += 16 + rand() * 26; continue } // gap
      const bw = 10 + rand() * 18, bh = 56 + rand() * 20
      const lean = rand() < .07 ? (rand() - .5) * .16 : 0
      g.save(); g.translate(x + bw / 2, y0 + 80); g.rotate(lean)
      g.fillStyle = cols[Math.floor(rand() * cols.length)]
      g.fillRect(-bw / 2, -bh, bw, bh)
      g.fillStyle = 'rgba(255,240,200,.55)'
      g.fillRect(-bw / 2 + 2, 4 - bh, bw - 4, 3)
      g.fillRect(-bw / 2 + 2, -bh * .55, bw - 4, 2)
      g.fillRect(-bw / 2 + 2, -12, bw - 4, 2)
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(bw / 2 - 3, -bh, 3, bh)
      g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(-bw / 2, -bh, 2, bh)
      g.restore()
      x += bw + 2
    }
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, y0 + 74, w, 6)
    g.fillStyle = '#54382a'; g.fillRect(0, y0 + 80, w, 7)
    g.fillStyle = 'rgba(255,214,160,.25)'; g.fillRect(0, y0 + 80, w, 2)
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
  const hand = (angle, len, width) => {
    g.strokeStyle = '#241a10'; g.lineWidth = width; g.lineCap = 'round'
    g.beginPath(); g.moveTo(128 - Math.sin(angle) * 16, 128 + Math.cos(angle) * 16)
    g.lineTo(128 + Math.sin(angle) * len, 128 - Math.cos(angle) * len); g.stroke()
  }
  hand((10.16 / 12) * Math.PI * 2, 62, 11)  // hour ~10:10
  hand((10 / 60) * Math.PI * 2, 92, 7)      // minute
  g.fillStyle = '#8a6a2a'; g.beginPath(); g.arc(128, 128, 9, 0, 7); g.fill()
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
    g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(24, y + 14, w - 48, 2)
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
      transparent: opacity < 1, opacity, side, depthWrite: opacity >= 1,
      // Brass/marble/glass catch the shared sky; matte stone barely.
      envMap: envTexture(),
      envMapIntensity: metal > .3 ? .85 : rough < .45 ? .5 : .18})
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
  // Built in room-local metres (x across, z toward the door wall,
  // y above the floor); the group carries the world placement and
  // colliders/lights are transformed out through world().
  constructor(spec, site, nextId) {
    this.spec = spec
    this.cx = site.room[0]; this.cz = site.room[1]
    this.floorY = site.doorY ?? STREET_Y
    this.yaw = Math.atan2(site.dir[0], site.dir[1])
    this.nextId = nextId
    this.group = new T.Group()
    this.group.position.set(this.cx, this.floorY, this.cz)
    this.group.rotation.y = this.yaw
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
    // Real facade glazing: see-through, so the lit room, residents
    // and props read from the sidewalk (and daylight reads in).
    this.facadeGlass = material(0xbfd8e2, {rough: .08, metal: .1,
      opacity: .16, side: T.DoubleSide})
    this.glassCool = basic(0xdcebf4)
    this.bulb = material(0xffe2b0, {emissive: 0xffc978, rough: .4})
    this.greenShade = material(0x1e6b4a, {emissive: 0x2e8a5e, emissiveIntensity: .55, rough: .35})
  }
  world(x, z) {
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw)
    return {x: this.cx + x * c + z * sn, z: this.cz - x * sn + z * c}
  }
  // Half-width of the (possibly tapered) room at local z.
  halfWidthAt(z) {
    const {W, D, taper = 1} = this.spec
    const t = Math.max(0, Math.min(1, (z + D / 2) / D))
    return W / 2 * (1 + (taper - 1) * t)
  }
  solid(x, y, z, w, h, d, yaw = 0, tag = 'building') {
    const at = this.world(x, z)
    this.colliders.push({id: this.nextId(), x: at.x, y: this.floorY + y,
      z: at.z, w, h, d, yaw: this.yaw + yaw, vx: 0, vy: 0, vz: 0,
      tag, grip: true, roof: true})
  }
  // box(w,h,d,mat,dx,dy,dz,opts) — dy is the centre height.
  box(w, h, d, mat, x, y, z, opts = {}) {
    const m = mesh(opts.geo ?? GEO.box, w, h, d, mat, x, y, z, opts)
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
    m.position.set(x, y, z)
    m.rotation.y = ry
    m.frustumCulled = false
    this.group.add(m)
    return m
  }
  // Shell: floor slab, back/side walls, ceiling, and the front
  // wall that IS the building facade — stone piers, full-height
  // glazed bays (see-through, with colliders) and one open doorway
  // (4.6 m, no leaf) you simply walk through. Tapered rooms
  // (Flatiron) angle their side walls and narrow the front wall.
  shell({floor, wall, ceil, wainscot = null, ceilY = null, wallH = null,
    frontH = null}) {
    const {W, D, H, taper = 1} = this.spec
    const cy = ceilY ?? H, wy = wallH ?? cy, fy = frontH ?? wy
    const fw = W * taper
    // Floor: exact footprint (strips when tapered), top at y=0.
    const strips = taper < 1 ? 6 : 1
    for (let i = 0; i < strips; i++) {
      const z0 = -D / 2 + i * D / strips, z1 = z0 + D / strips
      const wdt = Math.max(this.halfWidthAt(z0), this.halfWidthAt(z1)) * 2 + 1.2
      this.box(wdt, .3, D / strips + .02, floor, 0, -.15, (z0 + z1) / 2,
        {collide: [wdt, .3, D / strips]})
    }
    this.box(Math.min(W, fw) - 3, .06, D - 3, floor, 0, .03, 0)
    // Back wall solid; side walls solid (angled when tapered).
    this.box(W + 1.2, wy, .6, wall, 0, wy / 2, -D / 2 - .3, {collide: true})
    for (const sd of [-1, 1]) {
      // Side wall line from front corner (fw/2, D/2) to back corner
      // (W/2, -D/2): box +z axis points frontward/inward when tapered.
      const dx = (W - fw) / 2, len = Math.hypot(D, dx) + 1.2
      const yaw = Math.atan2(-sd * dx, D)
      const nx = Math.cos(yaw), nz = -Math.sin(yaw) // outward normal (sd>0)
      this.box(.6, cy, len, wall,
        sd * (W + fw) / 4 + sd * nx * .3, cy / 2, sd * nz * .3,
        {ry: yaw, collide: [.6, cy, len]})
    }
    if (ceil) {
      for (let i = 0; i < strips; i++) {
        const z0 = -D / 2 + i * D / strips, z1 = z0 + D / strips
        const wdt = Math.max(this.halfWidthAt(z0), this.halfWidthAt(z1)) * 2 + 1.2
        this.box(wdt, .5, D / strips + .02, ceil, 0, cy + .25, (z0 + z1) / 2,
          {collide: [wdt, .5, D / strips]})
      }
    }
    if (wainscot) {
      const {mat, h} = wainscot
      this.box(W - .4, h, .14, mat, 0, h / 2, -D / 2 + .08)
      for (const sd of [-1, 1]) {
        const dx = (W - fw) / 2, len = Math.hypot(D, dx)
        this.box(.14, h, len - .4, mat,
          sd * ((W + fw) / 4 - .08), h / 2, 0,
          {ry: Math.atan2(-sd * dx, D)})
        const segW = fw / 2 - 2.3
        if (segW > .5)
          this.box(segW, h, .14, mat, sd * (2.3 + segW / 2), h / 2, D / 2 - .08)
      }
      this.box(W - .3, .14, .2, this.bronze, 0, h + .07, -D / 2 + .1)
      for (const sd of [-1, 1]) {
        const dx = (W - fw) / 2
        this.box(.2, .14, Math.hypot(D, dx) - .3, this.bronze,
          sd * ((W + fw) / 4 - .1), h + .07, 0,
          {ry: Math.atan2(-sd * dx, D)})
      }
    }
    // Front facade wall at z = D/2: piers + glazed bays + doorway.
    const fz = D / 2 + .3, doorHalf = 2.3, doorH = 4.6
    const glassTop = fy - 1.1, sillH = .85
    // Header band over the whole front, transom glass over the door.
    this.box(fw + 1.2, 1.1, .6, wall, 0, fy - .55, fz, {collide: true})
    if (glassTop > doorH) {
      this.plane(doorHalf * 2, glassTop - doorH, this.facadeGlass,
        0, (doorH + glassTop) / 2, fz)
      this.solid(0, (doorH + glassTop) / 2, fz, doorHalf * 2,
        glassTop - doorH, .3)
      for (const mx of [-doorHalf / 2, 0, doorHalf / 2])
        this.box(.12, glassTop - doorH, .12, this.bronze, mx,
          (doorH + glassTop) / 2, fz)
    }
    this.box(doorHalf * 2 + .6, .35, .7, this.stonePlain, 0, doorH + .1, fz)
    // Piers: door jambs, then bays out to the corners.
    const pierXs = [doorHalf + .6]
    const bay = 7
    while (pierXs[pierXs.length - 1] + bay < fw / 2 - .4)
      pierXs.push(pierXs[pierXs.length - 1] + bay)
    if (fw / 2 - .6 > pierXs[pierXs.length - 1] + 1.6)
      pierXs.push(fw / 2 - .6)
    for (const sd of [-1, 1]) {
      let prev = doorHalf
      for (const px of pierXs) {
        // Glazed bay between the previous pier/door and this pier.
        const gx0 = prev + (prev === doorHalf ? 0 : .6), gx1 = px - .6
        if (gx1 - gx0 > .4) {
          const gw = gx1 - gx0, gx = sd * (gx0 + gx1) / 2
          this.plane(gw, glassTop - sillH, this.facadeGlass,
            gx, (sillH + glassTop) / 2, fz)
          this.solid(gx, fy / 2, fz, gw, fy, .3)
          this.box(gw, sillH, .6, wall, gx, sillH / 2, fz)
          // Mullions so the glass reads as windows, not a hole.
          const nM = Math.max(1, Math.round(gw / 1.8))
          for (let i = 1; i < nM; i++)
            this.box(.1, glassTop - sillH, .1, this.bronze,
              sd * (gx0 + gw * i / nM), (sillH + glassTop) / 2, fz)
          for (let i = 1; i < 4; i++)
            this.box(gw, .1, .1, this.bronze, gx,
              sillH + (glassTop - sillH) * i / 4, fz)
          // Arched head dressing inside the bay top.
          if (glassTop - sillH > 7)
            this.arch(gw, Math.min(gw * 1.15, glassTop - sillH), this.facadeGlass,
              gx, glassTop - Math.min(gw * 1.15, glassTop - sillH) / 2, fz - .04,
              Math.PI)
        }
        this.box(1.2, fy, .7, wall, sd * px, fy / 2, fz, {collide: true})
        prev = px
      }
      // Corner pier to the side wall.
      const cx0 = prev + .6
      if (fw / 2 + .6 - cx0 > .3)
        this.box(fw / 2 + .6 - cx0, fy, .7, wall,
          sd * (cx0 + fw / 2 + .6) / 2, fy / 2, fz, {collide: true})
    }
    // Doorway dressing: stone surround, open bronze doors swung
    // inside, EXIT sign. No leaf across the gap — walk straight in.
    const dz = D / 2
    for (const sd of [-1, 1]) {
      this.box(.55, 4.9, .8, this.stonePlain, sd * 2.55, 2.45, dz)
      this.box(1.9, 4.3, .12, this.bronze, sd * 3.05, 2.15, dz - .95,
        {ry: sd * .95})
      this.box(1.5, 2.6, .06, this.facadeGlass, sd * 3.05, 2.9, dz - .95,
        {ry: sd * .95})
    }
    this.plane(3.4, .55, material(0xffffff, {
      map: signTex('Exit · ' + this.spec.short, '#14181f', this.spec.accentCss),
      emissive: 0x888888, rough: .6}), 0, 5.35, dz - .45, {ry: Math.PI})
    // Entry runner.
    this.box(4.6, .05, 7, material(0x7a2430, {map: pbrTex('carpet', 'color', 2, 3),
      rough: .96}), 0, .06, dz - 3.6)
  }
  // Glazed entry gallery from the room doorway out to the street
  // door (Flatiron prow): floor, glass sides with colliders, roof.
  // Local frame: runs z = D/2 .. D/2 + len, 5.6 m wide.
  gallery(len) {
    const z0 = this.spec.D / 2, z1 = z0 + len, zm = (z0 + z1) / 2
    this.box(6.4, .3, len + .6, this.terrazzo, 0, -.15, zm,
      {collide: [6.4, .3, len + .6]})
    this.box(4.6, .05, len, material(0x7a2430, {
      map: pbrTex('carpet', 'color', 2, 6), rough: .96}), 0, .06, zm)
    for (const sd of [-1, 1]) {
      this.plane(len, 4.4, this.facadeGlass, sd * 2.8, 2.65, zm,
        {ry: Math.PI / 2})
      this.solid(sd * 2.8, 2.6, zm, .3, 5.2, len)
      this.box(.5, .85, len, this.stonePlain, sd * 2.8, .42, zm)
      this.box(.5, .5, len, this.bronze, sd * 2.8, 5.0, zm)
      for (let i = 0; i <= Math.floor(len / 3.5); i++)
        this.box(.34, 5.2, .34, this.bronze, sd * 2.8, 2.6,
          z0 + .4 + i * 3.5)
    }
    this.box(6.4, .35, len + .6, this.stonePlain, 0, 5.42, zm,
      {collide: [6.4, .35, len + .6]})
    this.signPlane(this.spec.name, this.spec.room, 5.2, 0, 4.35, z1 - .3, 0)
    this.lights.push({...this.world(0, zm), y: this.floorY + 4.6,
      dist: 24, decay: 1.6})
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
    const at = this.world(x, z)
    this.lights.push({x: at.x, y: this.floorY + dropY, z: at.z,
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
  r.shell({floor: r.terrazzo, wall: r.stone, ceil: null, wallH: 22.3,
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
    for (const z of [-11, 0, 11])
      r.archedWindow(s * (W / 2 - .12), 15.5, z, 7.6, 19, s > 0 ? -Math.PI / 2 : Math.PI / 2)
    for (const z of [-15.2, -5.5, 5.5, 15.2])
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
  // North wall only: the south wall is the glazed facade (shell),
  // so the concourse reads from the sidewalk through real glass.
  {
    const z = -(D / 2 - .12)
    for (const x of [-32, -21, -10.5, 10.5, 21, 32])
      r.archedWindow(x, 16.5, z, 6.4, 13, 0)
    for (const x of [-37.5, -26.5, -15.75, -5.25, 5.25, 15.75, 26.5, 37.5])
      r.pilaster(x, -(D / 2 - .35), 22.3, 0)
    r.box(W - 4, 1.0, .5, r.stoneDark, 0, 22.8, -(D / 2 - .3))
    for (const x of [-26, 26]) {
      r.arch(7.8, 9.3, r.stoneDark, x, 4.65, -(D / 2 - .04), 0)
      r.arch(7, 8.5, basic(0x3a2c1c), x, 4.25, -(D / 2 - .1), 0)
      r.signPlane('Subway · Shuttle', '', 6.4, x, 9.9, -(D / 2 - .5), 0)
    }
    r.signPlane('To Trains', '', 6.4, 0, 9.9, D / 2 - .5, Math.PI)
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
  for (const x of [-34, -18, 18, 34]) for (const z of [-13.2, 13.2])
    r.planter(x, z, 1.15)
  r.plane(4.6, 6.9, material(0xffffff, {map: flagTex(), rough: .9, side: T.DoubleSide}),
    0, 11.2, -(D / 2 - 2.3))
  r.cyl(.06, 5.0, r.brass, 0, 14.75, -(D / 2 - 2.3), {rz: Math.PI / 2, geo: GEO.cylLow})
  for (const x of [-28, -14, 0, 14, 28]) r.chandelier(x, 0, 19.5, 1.7)
  for (const x of [-21, 21]) for (const z of [-11, 11]) r.chandelier(x, z, 17.5, 1.25)
  r.waypoints = [[-30, 0], [-16, -8], [-8, 7], [8, -7], [16, 8], [30, 0],
    [0, 11], [0, -11], [-24, 11], [24, -11]]
  r.inspection = [3.6, 1.45, 2.6]
}

// ---- NYPL: Rose Main Reading Room -----------------------------------
function buildNypl(r) {
  const {W, D, H} = r.spec
  r.shell({floor: r.woodFloor, wall: r.stone, ceil: null, frontH: H + .5,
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
  // South wall is the glazed facade (shell): the stacks and reading
  // tables show through it from the terrace, no fake windows needed.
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
  for (const x of [-24.5, 24.5]) for (const z of [-6.4, 6.4]) {
    const at = r.world(x, z)
    r.lights.push({x: at.x, y: r.floorY + 3.4, z: at.z, dist: 30, decay: 1.6})
  }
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
  r.shell({floor, wall, ceil: null, frontH: H + .5,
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
  const nLift = empire ? 5 : kind === 'flatiron' ? 3 : 4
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
    // Framed photographs on the angled side walls.
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      const z = -8 + i * 9, hw = r.halfWidthAt(z)
      const ry = s > 0 ? -Math.PI / 2 + .21 : Math.PI / 2 - .21
      r.box(.18, 2.5, 3.6, r.oakDark, s * (hw - .3), 4.4, z, {ry: s * .21})
      r.plane(3.3, 2.2, material(0xffffff, {map: photoTex(i + (s > 0 ? 2 : 0)),
        rough: .85}), s * (hw - .45), 4.4, z, {ry})
    }
    // Mailboxes: brass grid on the back wall beside the prow bay.
    r.box(3.4, 3.2, .4, r.bronze, 9.2, 2.2, -(D / 2 - .45),
      {collide: [3.4, 3.2, .45], tag: 'prop'})
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++)
      r.box(.6, .62, .08, r.brass, 7.95 + i * .66, 1.05 + j * .76, -(D / 2 - .68))
  }
  // Directory, concierge desk, benches, planters, rope queue.
  const dirLines = empire
    ? ['OBSERVATORY · 86', 'LOBBY SHOPS', 'OFFICES A–M', 'OFFICES N–Z', 'SECURITY DESK']
    : chrysler
      ? ['CLOUD CLUB · 66', 'OFFICES A–M', 'OFFICES N–Z', 'LEXINGTON ARCADE', 'SECURITY']
      : ['OFFICES · 2–22', 'PROW STUDIO', 'MAIL ROOM', 'SUPERINTENDENT', 'SECURITY']
  if (kind === 'flatiron') {
    // Tapered side walls leave no flat west wall; directory stands
    // on the back wall opposite the mailboxes.
    r.box(2.9, 4.4, .35, r.bronze, -9.2, 2.6, -(D / 2 - .5),
      {collide: [2.9, 4.4, .4], tag: 'prop'})
    r.plane(2.5, 3.9, material(0xffffff, {
      map: directoryTex('DIRECTORY', dirLines), emissive: 0x555555, rough: .6}),
      -9.2, 2.6, -(D / 2 - .72))
  } else {
    r.box(.35, 4.4, 2.9, r.bronze, -(W / 2 - .5), 2.6, 0, {collide: [.4, 4.4, 2.9], tag: 'prop'})
    r.plane(2.5, 3.9, material(0xffffff, {
      map: directoryTex('DIRECTORY', dirLines), emissive: 0x555555, rough: .6}),
      -(W / 2 - .72), 2.6, 0, {ry: Math.PI / 2})
  }
  r.box(6.4, 1.12, 1.7, empire ? r.blackMarble : r.oakDark, 0, .56, D / 2 - 6.4,
    {collide: [6.4, 1.15, 1.75], tag: 'prop'})
  r.box(6.8, .12, 2.0, r.marbleWall, 0, 1.18, D / 2 - 6.4)
  r.signPlane(empire ? 'Observatory Tickets' : 'Concierge', '', 4.8, 0, 1.75,
    D / 2 - 7.32, Math.PI)
  for (const x of [-2.2, 2.2]) {
    r.cyl(.05, .7, r.brass, x, 1.6, D / 2 - 6.4, {geo: GEO.cylLow})
    r.box(.55, .36, .55, r.greenShade, x, 2.05, D / 2 - 6.4, {geo: GEO.cone})
  }
  for (const x of [-W / 4 - 1, W / 4 + 1]) for (const z of [-D / 4, D / 4 - 2])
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
// Dressing around the real open doorway: pilasters, name
// entablature, canopy, lanterns, planters, entry guide. Local
// frame: threshold at the origin, outward is +z, the glazed facade
// (room front wall / gallery mouth) behind at z<0. The interior
// itself is the reveal — no painted vista plane.
function buildPorch(spec, site, threshold, nextId) {
  const group = new T.Group()
  const [ox, oz] = site.dir
  const doorY = site.doorY ?? STREET_Y
  group.position.set(threshold.x, doorY, threshold.z)
  group.rotation.y = Math.atan2(ox, oz)
  const colliders = []
  const solid = (x, y, z, w, h, d) => {
    const c = Math.cos(group.rotation.y), sn = Math.sin(group.rotation.y)
    colliders.push({id: nextId(),
      x: threshold.x + x * c + z * sn, y: doorY + y,
      z: threshold.z - x * sn + z * c, w, h, d,
      yaw: group.rotation.y, vx: 0, vy: 0, vz: 0,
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
  // Pavement apron flush with the threshold (terrace level at NYPL).
  box(17, .18, 9, pbrMaterial('paving', 3, 2, {tint: 0xcfc8bc}), 0, -.07, 4.2,
    {collide: true})
  // Door surround: pilasters, entablature with the name, canopy.
  for (const sd of [-1, 1]) {
    box(1.1, 6.4, 1.1, stone, sd * 3.4, 3.2, .55, {collide: true})
    box(1.5, .7, 1.5, stonePlain, sd * 3.4, .35, .55)
    box(1.5, .6, 1.5, stonePlain, sd * 3.4, 6.15, .55)
    box(.2, .55, .2, darkMetal, sd * 4.35, 4.3, 1.1)
    box(.15, .34, .15, bulb, sd * 4.35, 4.28, 1.1)
  }
  box(9.6, 1.15, 1.3, stone, 0, 6.95, .55)
  const namePlane = mesh(GEO.plane, 8.8, 1.02, 1, material(0xffffff, {
    map: signTex(spec.name, '#1c1a16', '#e8c87a', spec.room),
    emissive: 0x777777, rough: .55}), 0, 6.95, 1.23)
  group.add(namePlane)
  box(8.6, .18, 3.4, spec.id === 'grand-central' || spec.id === 'nypl'
    ? stonePlain : bronze, 0, 5.85, 2.1)
  box(8.7, .34, .16, brass, 0, 5.72, 3.77)
  for (const sd of [-1, 1])
    box(.07, .07, 3.6, brass, sd * 3.9, 6.45, 2.1, {rx: .42, geo: GEO.cylLow})
  // Planters + flag poles where the real building has them.
  for (const sd of [-1, 1]) {
    box(1.15, .85, 1.15, bronze, sd * 5.6, .42, 3.2, {geo: GEO.cyl, collide: true})
    box(1.25, 1.1, 1.25, material(0x2e6b3e, {rough: .96}), sd * 5.6, 1.5, 3.2,
      {geo: GEO.sphere})
  }
  if (spec.id === 'nypl' || spec.id === 'grand-central')
    for (const sd of [-1, 1]) {
      box(.09, 9.5, .09, darkMetal, sd * 7.4, 4.75, 4.6, {geo: GEO.cylLow})
      const flag = mesh(GEO.plane, 2.6, 1.7, 1, material(0xffffff, {
        map: flagTex(), rough: .9, side: T.DoubleSide}), sd * 7.4 + 1.32, 8.4, 4.6)
      group.add(flag)
    }
  // Entry guide: glowing frame around the open doorway, chevron,
  // label, light beam.
  const guide = new T.Group()
  const guideMat = new T.MeshBasicMaterial({color: spec.accent, transparent: true,
    opacity: .92, depthWrite: false})
  const chevrons = []
  const gbox = (w, h, d, x, y, z) => {
    const m = mesh(GEO.box, w, h, d, guideMat, x, y, z)
    m.renderOrder = 9; guide.add(m); return m
  }
  for (const sd of [-1, 1]) gbox(.18, 5.6, .5, sd * 2.6, 2.8, .35)
  gbox(5.4, .2, .5, 0, 5.68, .35)
  const chev = mesh(GEO.cone, 1.15, 1.35, 1.15, guideMat, 0, 7.9, 2.2, {rx: Math.PI})
  chev.renderOrder = 9; guide.add(chev); chevrons.push({mesh: chev, y: 7.9})
  const enterLabel = label('Enter · ' + spec.room, spec.accentCss, 13)
  enterLabel.position.set(0, 9.3, 2.2)
  if (enterLabel.material) { enterLabel.material.depthTest = false; enterLabel.renderOrder = 11 }
  guide.add(enterLabel)
  const beam = new T.Mesh(GEO.cyl, new T.MeshBasicMaterial({color: spec.accent,
    transparent: true, opacity: .13, blending: T.AdditiveBlending,
    depthWrite: false, side: T.DoubleSide}))
  beam.scale.set(.7, 13, .7); beam.position.set(0, 6.5, 1.8)
  beam.frustumCulled = false; guide.add(beam)
  guide.visible = false
  guide.userData.dynamic = true // chevron bobs
  group.add(guide)
  mergeStatic(group, new Set([guide]))
  return {group, guide, guideMat, chevrons, colliders,
    light: {x: threshold.x + ox * 2, y: doorY + 4.6,
      z: threshold.z + oz * 2, dist: 26, decay: 1.6}}
}

// `respawn` is accepted for call-site compatibility and deliberately
// never called: entry/exit is walking through the open doorway.
export async function createInteriors(ctx, {motor, respawn, settings = null,
  tick = async () => {}}) {
  void motor; void respawn
  const city = ctx?.island ? 'manhattan' : 'sunset'
  const buildings = []
  let idCounter = 920000
  const nextId = () => idCounter++
  for (const spec of LANDMARK_INTERIORS) {
    const site = spec[city]
    const doorY = site.doorY ?? STREET_Y
    const room = new Room(spec, site, nextId)
    BUILDERS[spec.id](room)
    // Flatiron: glazed gallery from the prow door to the doorway.
    let galleryLen = 0
    if (site.gallery) {
      const doorLocal = roomLocal(
        {cx: room.cx, cz: room.cz, yaw: room.yaw},
        {x: site.door[0], z: site.door[1]})
      galleryLen = Math.max(2, doorLocal.v - spec.D / 2)
      room.gallery(galleryLen)
    }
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
        for (const sd of [-1, 1]) {
          wall(sd * w / 2, 0, t, d)
          const seg = (w - gap) / 2
          wall(sd * (gap / 2 + seg / 2), d / 2, seg, t)
        }
      }
    }
    const sliceGroup = new T.Group()
    room.group.add(sliceGroup)
    // Residents wandering the room in local coordinates (animated
    // while a player is near enough to see them, inside or through
    // the facade glass).
    const npcs = Array.from({length: spec.residents}, (_, k) => {
      const fig = makeFigure({detailed: !ctx.low, seed: 700 + k * 613 +
        spec.W * 7})
      const wp = room.waypoints[k % room.waypoints.length]
      fig.group.position.set(wp[0], 0, wp[1])
      fig.group.userData.dynamic = true
      room.group.add(fig.group)
      return {...fig, target: null, wait: k * 1.3, stride: k * 2.4,
        speed: .95 + (k % 3) * .18, yaw: k * 2.1}
    })
    mergeStatic(room.group, new Set(npcs.map(n => n.group).concat(sliceGroup)))
    ctx.freezeStatic?.(room.group)
    // Merged geometry and canvas atlases drop their CPU copies on
    // upload; PBR images register when they land (pbrTex).
    releaseStatic(room.group)
    // Visible from the sidewalk: drawn whenever the player is within
    // room LOD of the door, culled only when far away.
    room.group.visible = false
    ctx.scene.add(room.group)
    const threshold = site.gallery
      ? {x: site.door[0], z: site.door[1]}
      : room.world(0, spec.D / 2 + .6)
    const porch = buildPorch(spec, site, threshold, nextId)
    ctx.freezeStatic?.(porch.group)
    releaseStatic(porch.group)
    ctx.scene.add(porch.group)
    const cell = {cx: room.cx, cz: room.cz, floorY: doorY,
      W: spec.W, D: spec.D, H: spec.H, yaw: room.yaw}
    const insp = room.world(room.inspection[0], room.inspection[2])
    const exitAt = room.world(0, spec.D / 2 - 1.0)
    const arriveAt = room.world(0, spec.D / 2 - 3.4)
    const entry = {
      streetDoor: {x: site.door[0], y: doorY, z: site.door[1]},
      door: {x: threshold.x, y: doorY, z: threshold.z},
      inspection: {x: insp.x, y: doorY + room.inspection[1], z: insp.z},
    }
    buildings.push({
      id: spec.id, type: spec.name, name: spec.name, short: spec.short,
      room: spec.room, role: spec.room,
      group: room.group, sliceGroup, porch: porch.group, guide: porch.guide,
      guideMat: porch.guideMat,
      chevrons: porch.chevrons, colliders: [...room.colliders, ...porch.colliders],
      cellColliders: room.colliders, porchColliders: porch.colliders,
      centre: {x: site.centre[0], z: site.centre[1]},
      roomCentre: {x: room.cx, z: room.cz},
      floorY: doorY, W: spec.W, D: spec.D, H: spec.H, cell,
      entry, street: {...entry.streetDoor}, threshold,
      exit: {x: exitAt.x, y: doorY, z: exitAt.z},
      arrive: {x: arriveAt.x, y: doorY + .12, z: arriveAt.z},
      leave: {x: site.door[0] + site.dir[0] * 2, y: doorY + .12,
        z: site.door[1] + site.dir[1] * 2},
      outYaw: room.yaw,
      lights: room.lights, porchLight: porch.light,
      npcs, waypoints: room.waypoints, inside: false, galleryLen,
      warmed: false, lodOn: {room: false, porch: false, guide: false},
    })
    await tick('interior:' + spec.name)
  }

  releaseRoots = buildings.flatMap(b => [b.group, b.porch])
  // ---- Sourced slices (lazy) -------------------------------------
  // One chunk for all five rooms; loaded when the player first
  // nears a street door (visible through the glass), never at boot.
  // The hand-built rooms are complete without it.
  let sliceState = 'idle', slicePromise = null
  const sliceStats = {}
  function loadSlices() {
    if (slicePromise) return slicePromise
    sliceState = 'loading'
    slicePromise = import('./interior-assets.js').then(async mod => {
      const bytes = await (await fetch(mod.INTERIOR_ASSETS_GLB)).arrayBuffer()
      const scene = (await withKTX2(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder))
        .parseAsync(bytes, '')).scene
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
      const staged = []
      for (const b of buildings) {
        for (const p of SLICE_PLACEMENTS[b.id] ?? []) {
          const holder = new T.Group()
          holder.position.set(p.x, 0, p.z)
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
          staged.push([b, holder]); ctx.freezeStatic?.(holder)
        }
      }
      // Warm before showing: holders used to join sliceGroup (inside a
      // possibly visible room) the moment parsing landed, so the next
      // frame compiled every slice material and uploaded its 29
      // textures and geometry in one go. Staged apart, registered for
      // CPU-copy release first (the drop rides the upload), warmed in
      // idle slices, then added — the rooms are complete without the
      // slices, so they simply arrive a few idle slices later.
      const staging = new T.Group()
      for (const [, holder] of staged) staging.add(holder)
      releaseStatic(staging)
      await warmGroup(ctx.renderer, staging, ctx.camera, ctx.scene,
        'interior-slices')
      for (const [b, holder] of staged) b.sliceGroup.add(holder)
      // Slice geometry/bitmaps drop their CPU copies on upload;
      // revisiting reuses the GPU buffers.
      for (const b of buildings) releaseStatic(b.sliceGroup)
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
    const light = rigLight(ctx,'point',()=>new T.PointLight(),l=>{
      l.color.set(0xffe2b0); l.intensity=0; l.distance=42; l.decay=1.5 })
    ctx.scene.add(light); return light
  })
  const guide = createEntryGuide(MAP_ENTRY_LEGEND)
  let elapsed = 0, legendAt = 0
  const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t

  // No threshold logic at all: the doorway is an open gap in the
  // facade wall. step() only does LOD, lights, residents and the
  // guide prompt — it never moves the player.
  function step(dt, player, action, input, lamp = 0) {
    elapsed += dt
    const lod = ctx.quality?.detail ?? 1
    const desiredLights = []
    for (const b of buildings) {
      const c = b.cell
      const {u, v} = roomLocal(c, player)
      // The entry gallery counts as inside too (inEntryGallery):
      // sheltered from weather, and the street-door guide marker
      // hides once the player has walked through that door.
      const inside = (Math.abs(u) < c.W / 2 + 1 && v < c.D / 2 + 1 &&
        v > -c.D / 2 - 1 &&
        player.y > c.floorY - 3 && player.y < c.floorY + c.H + 3) ||
        inEntryGallery(b, player)
      b.inside = inside
      const doorDist = Math.hypot(player.x - b.entry.streetDoor.x,
        player.z - b.entry.streetDoor.z)
      const centreDist = Math.hypot(player.x - c.cx, player.z - c.cz)
      const streetLevel = Math.abs(player.y - b.entry.streetDoor.y) < 12
      // The room shows through the facade glass, so it is drawn
      // from the sidewalk and culled only past room LOD. The lodOn
      // latches carry the hysteresis (interiorLodVisible) separately
      // from `visible`, so the altitude/street-level/inside gates
      // below still hide at once without resetting the band.
      b.lodOn.room = interiorLodVisible(centreDist,
        INTERIOR_LOD.room * lod, b.lodOn.room)
      b.group.visible = b.lodOn.room && player.y < c.floorY + c.H + 60
      // Warm before first sight, once (interiorWarmDue): programs,
      // textures and buffers go up in idle slices while the room is
      // still culled. Fire-and-forget; warmGroup never rejects, and
      // spawning already inside the range is no worse than before.
      if (!b.warmed && interiorWarmDue(centreDist, lod)) {
        b.warmed = true
        warmGroup(ctx.renderer, b.group, ctx.camera, ctx.scene,
          'interior:' + b.id)
      }
      if (!pbrStarted && interiorPbrDue(doorDist)) startPbr()
      if (sliceState === 'idle' && doorDist < 80) loadSlices()
      b.lodOn.porch = interiorLodVisible(doorDist,
        INTERIOR_LOD.porch * lod, b.lodOn.porch)
      b.porch.visible = b.lodOn.porch && streetLevel
      b.lodOn.guide = interiorLodVisible(doorDist,
        INTERIOR_LOD.marker, b.lodOn.guide)
      b.guide.visible = b.lodOn.guide && streetLevel && !inside
      if (b.guide.visible) {
        for (const ch of b.chevrons)
          ch.mesh.position.y = ch.y + Math.sin(elapsed * 3) * .22
        // A slow breathing pulse on the frame/chevron so the open
        // doorway reads as the way in from down the sidewalk,
        // without a brighter static beacon.
        if (b.guideMat) b.guideMat.opacity = .78 + .18 * Math.sin(elapsed * 2.4)
      }
      if (inside || doorDist < 38) {
        // Nearest room lights fill the pool; they spill through the
        // glass onto the sidewalk as well as lighting the room.
        const sorted = [...b.lights].sort((p, q) =>
          Math.hypot(p.x - player.x, p.z - player.z) -
          Math.hypot(q.x - player.x, q.z - player.z))
        // Intensity eases with the player's distance to each place,
        // so a light entering/leaving the fixed pool (or the player
        // crossing the room) fades instead of popping.
        for (const place of sorted.slice(0, 4)) {
          const d = Math.hypot(place.x - player.x, place.z - player.z)
          const fade = Math.min(1, Math.max(.35, 1.15 - d / 55))
          desiredLights.push({place, intensity: (26 + 30 * lamp) * fade})
        }
        if (doorDist < 30)
          desiredLights.push({place: b.porchLight,
            intensity: (10 + 26 * lamp) *
              Math.min(1, Math.max(.3, 1.1 - doorDist / 42))})
      }
      // Residents wander while a player can see them (inside, or
      // through the glass from the sidewalk); frozen otherwise.
      if (centreDist < 75 && streetLevel) {
        for (const npc of b.npcs) {
          const pos = npc.group.position
          const npcWorld = roomWorld(c, pos.x, pos.z)
          npc.setDetail(Math.hypot(player.x - npcWorld.x,
            player.z - npcWorld.z) < INTERIOR_LOD.npcDetail)
          if (!npc.target || npc.wait > 0) {
            npc.wait -= dt
            poseFigure(npc, 'idle', elapsed * .9 + npc.stride)
            if (npc.wait <= 0) {
              const [dx, dz] = b.waypoints[Math.floor(Math.random() * b.waypoints.length)]
              npc.target = {x: dx, z: dz}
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
  const shapesOut = [] // reused per tick; caller copies synchronously
  function shapes(player) {
    const out = shapesOut; out.length = 0
    for (const b of buildings) {
      if (!player) { out.push(...b.colliders); continue }
      const c = b.cell
      const nearRoom = Math.hypot(player.x - c.cx, player.z - c.cz) <
          Math.hypot(c.W, c.D) / 2 + 26 + b.galleryLen &&
        player.y > c.floorY - 8 && player.y < c.floorY + c.H + 14
      if (nearRoom) out.push(...b.cellColliders)
      if (Math.hypot(player.x - b.threshold.x,
          player.z - b.threshold.z) < 60 &&
          Math.abs(player.y - b.floorY) < 14)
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
    loadSlices, sliceStats, loadPbr: startPbr,
    get pbrStarted() { return pbrStarted },
    get sliceState() { return sliceState },
    get slicesReady() { return slicePromise }}
}

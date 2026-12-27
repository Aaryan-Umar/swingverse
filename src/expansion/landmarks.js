import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {envTexture,makeNycProp,loadNycProps} from './props.js'
import {releaseStatic} from '../render/release.js'
import {adoptKTX2,cloneAdopted} from '../render/ktx2.js'

// NYC landmark skyline for Sunset City.
//
// Why Sunset only: Manhattan (the island) already models these buildings
// properly in src/island/landmarks/ (Empire State, Chrysler, Flatiron,
// Grand Central, the library with its lions, One WTC, the Brooklyn
// Bridge) and src/island/water/liberty.js (the Statue of Liberty), placed
// on the real footprints. Duplicating them from the expansion would clip
// through those models. Sunset City — the fresh-player default — is a
// Brooklyn-like shore looking across the river (z in [-662,-135]) at a
// generic Manhattan backdrop skyline (src/world/manhattan.js). So the
// landmarks stand in that backdrop, on the far shore, where the summit
// view (94,460,294, facing -z) reads them as the skyline: Liberty in the
// harbour, the library / Flatiron / Grand Central / brownstones along the
// waterfront, One WTC, Empire State and Chrysler rising behind.
//
// Generic landmark silhouettes only — no logos, lettering or trademarks.
// Facades are canvas-painted window grids (day albedo + night emissive)
// over the repo's sourced CC0 PBR sets in art/textures/ (ambientCG
// Bricks097, Poly Haven concrete; see ASSET-LICENCES.md).
//
// The five explorable landmarks are hollow at ground level: their
// bases are perimeter shells (front wall segments outside the room
// span, side/back walls, upper mass above the ceiling) so the
// interiors.js room inside the footprint shows through its glazed
// facade and its open doorway is walkable from the sidewalk. No
// solid ground-floor block, no teleport.
//
// Perf: geometry is merged per material bucket per landmark (a handful
// of draw calls each, ~25 total), no new lights, detail meshes (lions,
// clock, eagles, stoops, crown windows) toggle by player distance, and
// colliders ride ctx.movers filtered to the player's neighbourhood.

export const STREET_Y = -19.2
export const WATER_Y = -22.2

// Placements in Sunset world metres. `h` is metres above the street to
// the tip. The bridge crosses on x+z=-252, so nothing sits near that
// diagonal; the sun notch in the backdrop is around x/z=0.276 inland.
export const SUNSET_LANDMARKS = [
  {id:'liberty',     name:'Statue of Liberty',   x:-660, z:-460,  yaw:.35, h:93,  detail:900},
  {id:'one-wtc',     name:'One World Trade Center', x:-760, z:-1000, yaw:0, h:541, detail:1100},
  {id:'nypl',        name:'New York Public Library', explorable:true,      x:-430, z:-745,  yaw:0,   h:30,  detail:650},
  {id:'brownstones', name:'Brownstone row',      x:-545, z:-745,  yaw:0,   h:18,  detail:550},
  {id:'flatiron',    name:'Flatiron Building',   explorable:true, x:-170, z:-855,  yaw:0,   h:87,  detail:800},
  {id:'grand-central', name:'Grand Central Terminal', explorable:true, x:175,  z:-750,  yaw:0,   h:48,  detail:700},
  {id:'brownstones-e', name:'Brownstone row east', x:335, z:-745, yaw:0,   h:18,  detail:550},
  {id:'empire-state', name:'Empire State Building', explorable:true, x:575, z:-1200, yaw:0, h:443, detail:1200},
  {id:'chrysler',    name:'Chrysler Building',   explorable:true, x:1000,  z:-1230, yaw:0,   h:319, detail:1100},
]

// Manhattan already has every one of these modelled in place (see the
// header), so the expansion adds nothing there rather than doubling it.
export const MANHATTAN_LANDMARKS = []

export function landmarkPlacements(city) {
  return city === 'manhattan' ? MANHATTAN_LANDMARKS : SUNSET_LANDMARKS
}

// Detail (small ornament) shows inside its range, with hysteresis so it
// does not flicker on the boundary. The main merged silhouette is
// always drawn; frustum culling uses each mesh's bounding sphere.
export function detailVisible(dist, range, wasVisible) {
  return wasVisible ? dist < range * 1.15 : dist < range
}

// ---- materials -------------------------------------------------------

const PBR = {
  brick: {color:new URL('../../art/textures/megascans-red-brick/color.ktx2', import.meta.url).href,
    normal:new URL('../../art/textures/megascans-red-brick/normal.ktx2', import.meta.url).href,
    roughness:new URL('../../art/textures/megascans-red-brick/roughness.ktx2', import.meta.url).href},
  concrete: {color:new URL('../../art/textures/megascans-smooth-concrete/color.ktx2', import.meta.url).href,
    normal:new URL('../../art/textures/megascans-smooth-concrete/normal.ktx2', import.meta.url).href,
    roughness:new URL('../../art/textures/megascans-smooth-concrete/roughness.ktx2', import.meta.url).href},
  metal: {color:new URL('../../art/textures/megascans-corrugated-metal/color.ktx2', import.meta.url).href,
    normal:new URL('../../art/textures/megascans-corrugated-metal/normal.ktx2', import.meta.url).href,
    roughness:new URL('../../art/textures/megascans-corrugated-metal/roughness.ktx2', import.meta.url).href},
}
const texCache = new Map()
// Root whose PBR images drop their CPU copy once uploaded; the image
// arrives after the group is registered, so loading re-registers it
// (render/release.js, idempotent; medallion clones share the image and
// are counted there).
let releaseRoot = null
function pbrTex(set, map) {
  if (typeof document === 'undefined') return null
  const key = `${set}/${map}`
  if (!texCache.has(key)) {
    const tex = new T.Texture()
    adoptKTX2(tex,PBR[set][map],{srgb:map==='color',repeat:true,anisotropy:16})
      .then(ok=>{ if(!ok)new T.TextureLoader().load(
        PBR[set][map].replace(/\.ktx2$/,'.webp'),t=>{tex.image=t.image;tex.needsUpdate=true})
        if (releaseRoot) releaseStatic(releaseRoot, {geometry:false}) })
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 16
    if (map === 'color') tex.colorSpace = T.SRGBColorSpace
    texCache.set(key, tex)
  }
  return texCache.get(key)
}

// Deterministic pseudo-random for window lighting/variation.
const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647

// Canvas facade: one tile is `cols` window bays by `rows` floors. The
// albedo carries piers/spandrels and dark glass; the emissive twin is
// black with a share of the windows lit, so night costs one uniform.
function facadeTextures({cols, rows, wall, pier, glass, lit, litShare, seed}) {
  if (typeof document === 'undefined') return {map:null, emissiveMap:null}
  const key = `facade/${seed}/${cols}x${rows}`
  if (texCache.has(key)) return texCache.get(key)
  const w = 512, h = 512, cw = w / cols, ch = h / rows
  const mk = draw => {
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    draw(canvas.getContext('2d'))
    const tex = new T.CanvasTexture(canvas)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 16
    tex.colorSpace = T.SRGBColorSpace
    return tex
  }
  const rand = rng(seed)
  const cells = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++)
    cells.push({c, r, v:rand(), on:rand() < litShare, warm:rand()})
  const map = mk(g => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h)
    // Stone coursing + weathering streaks under the spandrels.
    g.fillStyle = 'rgba(0,0,0,.07)'
    for (let y = 0; y < h; y += ch / 3) g.fillRect(0, y, w, 1)
    for (const {c, r, v, warm} of cells) {
      const x = c * cw, y = r * ch
      g.fillStyle = pier; g.fillRect(x, y, cw * .22, ch)          // pier
      g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(x, y + ch * .86, cw, ch * .14) // spandrel shade
      const gx = x + cw * .3, gy = y + ch * .14, gw = cw * .52, gh = ch * .66
      const tone = .82 + v * .36
      // Frame reveal shadow, then glass with a diagonal sky sheen
      // whose strength varies bay to bay.
      g.fillStyle = 'rgba(20,18,16,.55)'; g.fillRect(gx - 2, gy - 2, gw + 4, gh + 4)
      const grad = g.createLinearGradient(gx, gy, gx + gw, gy + gh)
      grad.addColorStop(0, `rgb(${glass[0]*tone*1.18|0},${glass[1]*tone*1.18|0},${glass[2]*tone*1.18|0})`)
      grad.addColorStop(.55, `rgb(${glass[0]*tone|0},${glass[1]*tone|0},${glass[2]*tone|0})`)
      grad.addColorStop(1, `rgb(${glass[0]*tone*.72|0},${glass[1]*tone*.72|0},${glass[2]*tone*.72|0})`)
      g.fillStyle = grad; g.fillRect(gx, gy, gw, gh)
      if (warm > .62) { // half-drawn blind
        g.fillStyle = 'rgba(226,218,198,.82)'
        g.fillRect(gx, gy, gw, gh * (.3 + warm * .35))
        g.fillStyle = 'rgba(0,0,0,.16)'
        for (let by = gy + 3; by < gy + gh * .62; by += 4) g.fillRect(gx, by, gw, 1)
      }
      if (v > .84) { // window AC unit with vent slats
        g.fillStyle = '#9aa0a4'; g.fillRect(gx + gw * .14, gy + gh * .66, gw * .72, gh * .34)
        g.fillStyle = 'rgba(0,0,0,.30)'
        for (let ay = gy + gh * .70; ay < gy + gh; ay += 3)
          g.fillRect(gx + gw * .18, ay, gw * .64, 1)
      }
      g.fillStyle = 'rgba(0,0,0,.38)'
      g.fillRect(gx + gw/2 - 1, gy, 2, gh)                        // mullion
      g.fillRect(gx, gy + gh * .52, gw, 2)                        // sash rail
      g.fillStyle = 'rgba(255,255,255,.38)'; g.fillRect(gx - 2, gy + gh + 2, gw + 4, 2) // sill
      g.fillStyle = 'rgba(40,34,28,.20)'                          // drip stain
      g.fillRect(gx + gw * .2, gy + gh + 4, gw * .6, ch * .12)
    }
  })
  const emissiveMap = mk(g => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h)
    for (const {c, r, on, warm} of cells) {
      if (!on) continue
      const x = c * cw + cw * .3, y = r * ch + ch * .14
      g.fillStyle = warm < .8 ? lit : '#cfe4ff'
      g.globalAlpha = .55 + warm * .45
      g.fillRect(x, y, cw * .52, ch * .66)
      g.globalAlpha = .85; g.fillStyle = '#000'
      g.fillRect(x + cw * .26 - 1, y, 2, ch * .66)
      g.fillRect(x, y + ch * .34, cw * .52, 2)
    }
    g.globalAlpha = 1
  })
  const out = {map, emissiveMap}
  texCache.set(key, out)
  return out
}

function makeMaterials() {
  const limestone = facadeTextures({cols:6, rows:12, wall:'#ded3ba', pier:'#eae1ca',
    glass:[96,110,128], lit:'#ffc27a', litShare:.34, seed:1234567})
  const glass = facadeTextures({cols:6, rows:12, wall:'#7ea2bc', pier:'#9dbcd2',
    glass:[84,118,150], lit:'#ffd9a0', litShare:.26, seed:7654321})
  const std = o => new T.MeshStandardMaterial({vertexColors:true, ...o})
  const mats = {
    // Window-grid facades. UVs are in tile units (see Builder), so one
    // tile = 18 m of bays by 36 m of floors for limestone, 24x48 glass.
    limestone: std({map:limestone.map, emissiveMap:limestone.emissiveMap,
      emissive:0xffffff, emissiveIntensity:0, roughness:.78, metalness:0,
      envMap:envTexture(), envMapIntensity:.28}),
    glass: std({map:glass.map, emissiveMap:glass.emissiveMap,
      emissive:0xffffff, emissiveIntensity:0, roughness:.24, metalness:.35,
      envMap:envTexture(), envMapIntensity:.55}),
    stone: std({map:pbrTex('concrete','color'), normalMap:pbrTex('concrete','normal'),
      normalScale:new T.Vector2(.35,.35),
      roughnessMap:pbrTex('concrete','roughness'), roughness:.95, metalness:0}),
    marble: std({roughness:.38, metalness:0, envMap:envTexture(), envMapIntensity:.5}),
    brick: std({map:pbrTex('brick','color'), normalMap:pbrTex('brick','normal'),
      roughnessMap:pbrTex('brick','roughness'), roughness:.92, metalness:0}),
    steel: std({map:pbrTex('metal','color'), normalMap:pbrTex('metal','normal'), roughnessMap:pbrTex('metal','roughness'), roughness:.5, metalness:.7, envMap:envTexture(), envMapIntensity:.6}),
    patina: std({roughness:.62, metalness:.25, envMap:envTexture(), envMapIntensity:.5}),
    plain: std({roughness:.84, metalness:.05, envMap:envTexture(), envMapIntensity:.22}),
    // Lit detail: clock face, torch, crown windows, arched glass. One
    // basic material whose colour is driven by the lamp level at night;
    // vertex colours carry the tint, fog still applies.
    glow: new T.MeshBasicMaterial({vertexColors:true, fog:true}),
  }
  return mats
}

// World metres per texture tile, per bucket, for UV scaling.
const TILE = {limestone:[18,36], glass:[24,48], stone:[6,6], marble:[5,5],
  brick:[4.5,4.5], steel:[8,8], patina:[8,8], plain:[8,8], glow:[8,8]}

// ---- geometry builder -------------------------------------------------
// Collects transformed geometries per bucket, then merges each bucket
// into one mesh. Local frame: landmark at origin, street at y=0, the
// show facade facing +z (toward the player shore).

class Builder {
  constructor() { this.buckets = new Map() }
  add(bucket, geo, color = 0xffffff) {
    let g = geo.index ? geo.toNonIndexed() : geo
    const n = g.attributes.position.count
    const c = new T.Color(color)
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { colors[i*3] = c.r; colors[i*3+1] = c.g; colors[i*3+2] = c.b }
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    if (!g.attributes.uv)
      g.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2))
    if (!this.buckets.has(bucket)) this.buckets.set(bucket, [])
    this.buckets.get(bucket).push(g)
    return g
  }
  // Scale box UVs so the texture tile keeps its world size on each face.
  box(bucket, x, y, z, w, h, d, {color, yaw = 0, rx = 0, rz = 0} = {}) {
    const g = new T.BoxGeometry(w, h, d)
    const [tw, th] = TILE[bucket]
    const uv = g.attributes.uv
    const faces = [[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]]
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
      const k = f * 4 + i
      uv.setXY(k, uv.getX(k) * faces[f][0] / tw, uv.getY(k) * faces[f][1] / th)
    }
    if (rx) g.rotateX(rx)
    if (rz) g.rotateZ(rz)
    if (yaw) g.rotateY(yaw)
    g.translate(x, y, z)
    return this.add(bucket, g, color)
  }
  cyl(bucket, x, y, z, rTop, rBot, h, seg = 12, {color, yaw = 0, rx = 0, rz = 0} = {}) {
    const g = new T.CylinderGeometry(rTop, rBot, h, seg)
    const [tw, th] = TILE[bucket]
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) * 2 * Math.PI * Math.max(rTop, rBot) / tw, uv.getY(i) * h / th)
    if (rx) g.rotateX(rx)
    if (rz) g.rotateZ(rz)
    if (yaw) g.rotateY(yaw)
    g.translate(x, y, z)
    return this.add(bucket, g, color)
  }
  sphere(bucket, x, y, z, rx, ry, rz, {color, seg = 10} = {}) {
    const g = new T.SphereGeometry(1, seg, Math.max(6, seg - 3))
    g.scale(rx, ry, rz)
    g.translate(x, y, z)
    return this.add(bucket, g, color)
  }
  // Rod between two points (cables, legs, arms, spire rings' spokes).
  rod(bucket, a, b, r, {color, seg = 6} = {}) {
    const va = new T.Vector3(...a), vb = new T.Vector3(...b)
    const dir = vb.clone().sub(va), len = dir.length()
    const g = new T.CylinderGeometry(r, r, len, seg)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 1, 0), dir.normalize()))
    const mid = va.add(vb).multiplyScalar(.5)
    g.translate(mid.x, mid.y, mid.z)
    return this.add(bucket, g, color)
  }
  // Extruded footprint prism: points are [x,z] pairs, y0..y1.
  prism(bucket, points, y0, y1, {color} = {}) {
    const shape = new T.Shape()
    points.forEach(([x, z], i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z))
    shape.closePath()
    const g = new T.ExtrudeGeometry(shape, {depth:y1 - y0, bevelEnabled:false})
    g.rotateX(-Math.PI / 2) // shape plane -> XZ, extrusion -> +y
    g.translate(0, y0, 0)
    const [tw, th] = TILE[bucket]
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tw, uv.getY(i) / th)
    return this.add(bucket, g, color)
  }
  // Loft between two same-count rings of [x,z] points, with a flat cap.
  loft(bucket, ring0, y0, ring1, y1, {color, cap = true} = {}) {
    const [tw, th] = TILE[bucket]
    const pos = [], uvs = []
    let u = 0
    const n = ring0.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const a = ring0[i], b = ring0[j], c = ring1[j], d = ring1[i]
      const w = Math.hypot(b[0]-a[0], b[1]-a[1])
      const quad = [[a,y0,u],[b,y0,u+w],[c,y1,u+w],[a,y0,u],[c,y1,u+w],[d,y1,u]]
      for (const [p, y, uu] of quad) {
        pos.push(p[0], y, p[1]); uvs.push(uu / tw, (y - y0) / th)
      }
      u += w
    }
    if (cap) {
      const cx = ring1.reduce((s, p) => s + p[0], 0) / n
      const cz = ring1.reduce((s, p) => s + p[1], 0) / n
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        for (const p of [[cx,cz], ring1[j], ring1[i]]) {
          pos.push(p[0], y1, p[1]); uvs.push(p[0] / tw, p[1] / th)
        }
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    g.computeVertexNormals()
    return this.add(bucket, g, color)
  }
  build(materials, name) {
    const group = new T.Group()
    group.name = name
    let tris = 0
    for (const [bucket, geos] of this.buckets) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)
      merged.computeBoundingSphere()
      const mesh = new T.Mesh(merged, materials[bucket])
      mesh.name = `${name}:${bucket}`
      mesh.frustumCulled = true
      tris += merged.attributes.position.count / 3
      group.add(mesh)
    }
    return {group, tris, drawCalls:group.children.length}
  }
}

const rectRing = (hx, hz) => [[-hx,-hz],[hx,-hz],[hx,hz],[-hx,hz]]

// Hollow ground floor for an explorable landmark: perimeter walls
// up to `ceil` (the interior ceiling), front (+z) wall only outside
// the room span `roomW` — the room's own glazed facade and open
// doorway fill the middle. Returns wall colliders (local).
function hollowBase(b, {w, d, ceil, roomW, bucket = 'limestone', color}) {
  const t = 1.2, colliders = []
  const wall = (x, z, ww, dd) => {
    b.box(bucket, x, ceil / 2, z, ww, ceil, dd, {color})
    colliders.push([x, ceil / 2, z, ww, ceil, dd, 0, true])
  }
  wall(0, -d / 2 + t / 2, w, t)                       // back
  for (const sd of [-1, 1]) wall(sd * (w / 2 - t / 2), 0, t, d) // sides
  const segW = (w - roomW) / 2
  if (segW > .5) for (const sd of [-1, 1])
    wall(sd * (roomW / 2 + segW / 2), d / 2 - t / 2, segW, t)   // front segs
  return colliders
}
const chamferRing = (hx, hz, cut) => [
  [-hx+cut,-hz],[hx-cut,-hz],[hx,-hz+cut],[hx,hz-cut],
  [hx-cut,hz],[-hx+cut,hz],[-hx,hz-cut],[-hx,-hz+cut]]

// ---- the landmarks ----------------------------------------------------
// Each returns {main, detail, colliders} builders + local collider boxes
// [x, yCentre, z, w, h, d, yaw, roof].

function empireState() {
  const b = new Builder(), d = new Builder()
  const tint = 0xf7ecd2, trim = 0xe6d6b2
  // Hollow podium: upper band over the 16 m lobby ceiling, perimeter
  // walls around it, glazed facade + doorway in the middle (interiors).
  b.box('limestone', 0, 18.25, 0, 112, 3.5, 74, {color:tint})
  const baseColliders = hollowBase(b, {w:112, d:74, ceil:16.5, roomW:58,
    color:tint})
  b.box('marble', 0, 20.7, 0, 114, 1.4, 76, {color:trim})
  b.box('limestone', 0, 110, 0, 68, 180, 50, {color:tint})            // shaft
  b.box('marble', 0, 200.7, 0, 70, 1.4, 52, {color:trim})
  b.box('limestone', 0, 225, 0, 60, 50, 44, {color:tint})             // setback tier
  b.box('marble', 0, 250.7, 0, 62, 1.4, 46, {color:trim})
  b.box('limestone', 0, 285, 0, 52, 70, 38, {color:tint})             // to the 86th deck, 320
  b.box('marble', 0, 320.8, 0, 55, 1.6, 41, {color:trim})
  // Corner piers run the shaft, the building's vertical emphasis.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    d.box('stone', sx * 34.4, 110, sz * 25.4, 2.2, 180, 2.2, {color:trim})
    d.box('stone', sx * 26.4, 285, sz * 19.4, 2, 70, 2, {color:trim})
  }
  // Mooring mast: tapered octagon drum, ring, cone and needle to 443.
  b.cyl('marble', 0, 346, 0, 11, 15, 52, 8, {color:tint, yaw:Math.PI/8})
  b.cyl('marble', 0, 373, 0, 12, 12, 2.4, 8, {color:trim, yaw:Math.PI/8})
  b.cyl('steel', 0, 392, 0, 1.2, 7, 36, 8, {color:0xc8ceda})
  b.cyl('steel', 0, 426, 0, .25, 1.1, 34, 6, {color:0x8b95a8})
  // Floodlit deck band, read at night through the glow bucket.
  d.cyl('glow', 0, 326, 0, 16.5, 17.5, 7, 8, {color:0xecc890, yaw:Math.PI/8})
  d.box('glow', 0, 253.5, 0, 54, 3.4, 40, {color:0xecc890})
  for (const wy of [338, 350, 362])
    d.cyl('glow', 0, wy, 0, 14.6 - (wy - 338) * .14, 14.9 - (wy - 338) * .14, 3.2, 8,
      {color:0xe8c088, yaw:Math.PI/8})
  d.box('marble', 0, 16.5, 39.5, 20, 1.2, 5, {color:trim})
  const colliders = [
    ...baseColliders,
    [0, 18.25, 0, 112, 3.5, 74, 0, true],
    [0, 170, 0, 68, 300, 50, 0, false],
    [0, 320, 0, 52, 2, 38, 0, true],
    [0, 372, 0, 24, 104, 24, 0, false],
  ]
  return {main:b, detail:d, colliders}
}

function chrysler() {
  const b = new Builder(), d = new Builder()
  const tint = 0xf2eeee, trim = 0xb0aec0, steel = 0xc6c9d6
  // Hollow base: solid above the 15 m lobby ceiling, perimeter
  // walls around it, glazed facade + doorway in the middle.
  b.box('limestone', 0, 38.75, 0, 62, 46.5, 62, {color:0xe8ddd2})
  const baseColliders = hollowBase(b, {w:62, d:62, ceil:15.5, roomW:46,
    color:0xe8ddd2})
  b.box('marble', 0, 62.7, 0, 64, 1.4, 64, {color:trim})
  b.box('limestone', 0, 93, 0, 46, 62, 46, {color:tint})              // setback tier
  b.box('limestone', 0, 175, 0, 36, 104, 36, {color:tint})            // shaft to 227
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    d.box('stone', sx * 18.4, 175, sz * 18.4, 1.8, 104, 1.8, {color:trim})
  // Dark window stripes up the shaft faces.
  for (const sd of [-1, 1]) for (let i = -2; i <= 2; i++) {
    d.box('plain', i * 6.4, 175, sd * 18.25, 2.2, 100, .5, {color:0x4a4c5c})
    d.box('plain', sd * 18.25, 175, i * 6.4, .5, 100, 2.2, {color:0x4a4c5c})
  }
  // Winged corner ornaments at the setbacks, eagles at the 61st floor:
  // angled steel slabs leaning off each corner.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    d.box('steel', sx * 24, 118, sz * 24, 7, 1.2, 7, {color:steel, yaw:Math.PI/4})
    d.box('steel', sx * 20.5, 196, sz * 20.5, 8, 1.4, 3.2,
      {color:steel, yaw:Math.atan2(sz, sx), rz:sx * .5})
  }
  // The crown: seven stainless terraces, each an arched tier stepping in.
  const terraces = [15, 13, 11, 9.2, 7.4, 5.6, 3.9]
  let y = 227
  terraces.forEach((half, i) => {
    const stepH = 6.4 - i * .35
    b.box('steel', 0, y + stepH/2, 0, half * 2, stepH, half * 2, {color:steel})
    b.box('steel', 0, y + .5, 0, half * 2 + .8, 1, half * 2 + .8, {color:0x7e8296})
    // Arch ribs on the show faces + triangular lit windows along them.
    for (const s of [-1, 1]) {
      d.cyl('steel', 0, y + stepH * .45, s * (half - .4), half * .62, half * .62,
        stepH * .9, 12, {color:0xb9bdcf, rx:Math.PI/2})
      d.box('steel', 0, y + stepH + 1.1, s * (half + .25), half * 1.5, 2.2, .7,
        {color:0xd8dae6})
      for (let k = -2; k <= 2; k++)
        d.box('glow', k * half * .34, y + stepH * .55, s * (half + .3), 1.5, 2.4, .4,
          {color:0xffe2b0, rz:.6})
    }
    y += stepH
  })
  d.box('glow', 0, 228.5, 0, 32, 2.6, 32, {color:0xe8d8ae})
  b.cyl('steel', 0, y + 22, 0, .2, 2.6, 48, 8, {color:0xd8dae6})      // needle to ~319
  d.box('steel', 0, 15.5, 33.5, 16, 1, 4.6, {color:0x9aa0b2})
  const colliders = [
    ...baseColliders,
    [0, 38.75, 0, 62, 46.5, 62, 0, true],
    [0, 145, 0, 36, 166, 36, 0, false],
    [0, 240, 0, 30, 26, 30, 0, false],
  ]
  return {main:b, detail:d, colliders}
}

function oneWtc() {
  const b = new Builder(), d = new Builder()
  b.box('stone', 0, 12, 0, 62, 24, 62, {color:0xdde4ec})              // podium
  b.box('glass', 0, 13, 31.2, 56, 20, .8, {color:0xeaf2f8})
  // Square base chamfering to a square turned 45 degrees at the top:
  // three lofted stages of an 8-gon ring with growing corner cuts.
  const stages = [
    {y0:24, y1:150, hx:28, cut:2},
    {y0:150, y1:290, hx:27, cut:11},
    {y0:290, y1:417, hx:25, cut:19},
  ]
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i], next = stages[i + 1]
    b.loft('glass', chamferRing(s.hx, s.hx, s.cut), s.y0,
      chamferRing(next?.hx ?? 24, next?.hx ?? 24, next?.cut ?? 21), s.y1,
      {color:0xe2eef8, cap:i === stages.length - 1})
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.rod('steel', [sx * 27.4, 26, sz * 27.4], [sx * 17.5, 415, sz * 17.5], .55,
      {color:0xdde6f0})
  b.box('steel', 0, 419, 0, 34, 4, 34, {color:0xc2ccd8, yaw:Math.PI/4}) // parapet ring deck
  // Spire with its stacked rings, 421 to 541.
  b.cyl('steel', 0, 481, 0, .4, 3.4, 120, 10, {color:0xd7dee8})
  for (let i = 0; i < 5; i++)
    d.cyl('steel', 0, 438 + i * 17, 0, 3.6 - i * .55, 3.6 - i * .55, 1.6, 10,
      {color:0xe8eef6})
  d.cyl('glow', 0, 428, 0, 4.4, 4.4, 3, 10, {color:0xcfe4ff})
  const colliders = [
    [0, 12, 0, 62, 24, 62, 0, true],
    [0, 220, 0, 52, 394, 52, 0, false],
    [0, 417, 0, 34, 2, 34, Math.PI/4, true],
  ]
  return {main:b, detail:d, colliders}
}

function flatiron() {
  const b = new Builder(), d = new Builder()
  const tint = 0xf4e6c4, trim = 0xe0cba0
  // Wedge footprint, rounded prow toward +z (the player shore).
  const wedge = s => [[-34*s,-42*s],[34*s,-42*s],[13*s,18*s],[5*s,34*s],
    [0,38*s],[-5*s,34*s],[-13*s,18*s]]
  // Hollow wedge base: perimeter walls following the footprint up
  // to the 13 m lobby ceiling, with a gap at the prow where the
  // glazed entry gallery (interiors) reaches the street door.
  const baseColliders = []
  {
    const pts = wedge(1.04)
    const edge = (a, c) => {
      const dx = c[0] - a[0], dz = c[1] - a[1]
      const len = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz)
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2
      b.box('limestone', mx, 6.75, mz, 1.0, 13.5, len, {color:0xe8d4ae, yaw})
      baseColliders.push([mx, 6.75, mz, 1.0, 13.5, len, yaw, true])
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length]
      // Prow edges: stop short of the gallery mouth (|x| < 3.6).
      if (Math.abs(a[0]) <= 5.2 && a[1] > 30 && Math.abs(c[0]) < .1) {
        edge(a, [Math.sign(a[0]) * 3.6, 36.2]); continue
      }
      if (Math.abs(a[0]) < .1 && Math.abs(c[0]) <= 5.2 && c[1] > 30) {
        edge([-3.6, 36.2], c); continue
      }
      edge(a, c)
    }
  }
  b.prism('limestone', wedge(1), 13.5, 76, {color:tint})              // shaft
  b.prism('marble', wedge(1.03), 76, 78.5, {color:trim})               // capital band
  b.prism('marble', wedge(1.07), 78.5, 81, {color:trim})               // great cornice
  b.prism('limestone', wedge(.94), 81, 87, {color:tint})              // attic
  // Arched capital windows along both long fronts.
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
    const t = i / 6
    d.box('glow', s * (30 - 22 * t), 72, -36 + 62 * t, .5, 5, 2.6,
      {color:0xecc890, yaw:s * .62})
  }
  for (const sd of [-1, 1]) for (let i = 0; i < 9; i++) {
    const t = i / 8
    d.box('marble', sd * (32.5 - 24 * t), 42, -38 + 68 * t, 1.1, 66, 1.1,
      {color:trim, yaw:sd * .62})
  }
  for (const sd of [-1, 1]) for (let i = 0; i < 16; i++) {
    const t = i / 15
    d.box('marble', sd * (35 - 27 * t), 77.2, -40 + 72 * t, 1.4, 1.6, 1.4,
      {color:trim, yaw:sd * .62})
  }
  waterTower(d, 0, 87, -26, 1)
  const colliders = [...baseColliders,
    [0, 50.25, -4, 62, 73.5, 76, 0, true]]
  return {main:b, detail:d, colliders}
}

function grandCentral() {
  const b = new Builder(), d = new Builder()
  const tint = 0xf2e8ce, trim = 0xdfcda2
  // Hollow terminal block: perimeter walls to the cornice, header
  // over the concourse's glazed facade (vault springing at 22.3),
  // roof slab above the vault crown. Wings stay solid.
  const baseColliders = hollowBase(b, {w:118, d:34, ceil:34, roomW:84,
    bucket:'marble', color:tint})
  b.box('marble', 0, 28.15, 16.4, 85.2, 11.7, 1.2, {color:tint}) // header
  b.box('marble', 0, 33.7, 0, 118, .6, 34, {color:trim})         // roof slab
  baseColliders.push([0, 28.15, 16.4, 85.2, 11.7, 1.2, 0, true],
    [0, 33.7, 0, 118, .6, 34, 0, true])
  b.box('marble', 0, 35, 0, 122, 2, 37, {color:trim})                  // cornice
  b.box('marble', 0, 40, -2, 64, 8, 26, {color:tint})             // attic
  for (const s of [-1, 1])
    b.box('marble', s * 74, 12, 2, 30, 24, 30, {color:tint})       // side wings
  // Three great arched windows between paired columns on the show face.
  // The three great arches are the concourse's real glazed facade
  // (interiors); only mullions and paired columns dress it here.
  for (const ax of [-34, 0, 34]) {
    for (const mx of [-5, 0, 5])
      d.box('stone', ax + mx, 18, 17.9, .55, 26, .4, {color:0x8a7a5c})
    for (const my of [11, 18, 25])
      d.box('stone', ax, my, 17.9, 15, .55, .4, {color:0x8a7a5c})
    for (const s of [-1, 1])
      d.cyl('marble', ax + s * 10.5, 17, 18.2, 1.5, 1.5, 30, 10, {color:0xffffff})
  }
  // The clock group: plinth, white clock face with hands, flanking
  // statues and the eagle's spread wings, simplified to silhouettes.
  d.box('marble', 0, 45.5, 12, 20, 3, 6, {color:trim})
  d.cyl('marble', 0, 50.5, 14.2, 3.9, 3.9, .7, 20, {color:0xe2d0a4, rx:Math.PI/2})
  d.cyl('glow', 0, 50.5, 14.5, 3.4, 3.4, .8, 20, {color:0xfff6dd, rx:Math.PI/2})
  d.sphere('marble', 0, 54.6, 12, 1.5, 1.9, 1.3, {color:0xe8d8b2})
  d.sphere('marble', 0, 56.8, 12.6, .8, .85, .9, {color:0xf2e6c8})
  d.box('plain', 0, 51.6, 15, .45, 2.6, .3, {color:0x2a2f3a})
  d.box('plain', 1, 50.5, 15, 2.2, .45, .3, {color:0x2a2f3a})
  for (const s of [-1, 1]) {
    d.cyl('marble', s * 7.5, 49.5, 12, 1.1, 1.7, 5.5, 8, {color:0xf2e6c8}) // statue
    d.sphere('marble', s * 7.5, 53, 12, 1, 1.1, 1, {color:0xf2e6c8})
    d.box('marble', s * 4.4, 54.2, 12, 7.6, .8, 3.4, {color:0xe8d8b2, rz:s * .3}) // eagle wing
  }
  for (let i = 0; i < 13; i++) for (const wy of [8, 15, 22, 29]) {
    const wx = -54 + i * 9
    if ([-34, 0, 34].some(ax => Math.abs(wx - ax) < 11)) continue
    if (Math.abs(wx) < 44 && wy < 24) continue // glazed concourse facade
    d.box('plain', wx, wy, 17.3, 2.6, 4.2, .5, {color:0x39434f})
  }
  for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) for (const wy of [12, 22])
    d.box('plain', sd * 59.3, wy, -10 + i * 10, .5, 4.6, 2.8, {color:0x39434f})
  waterTower(d, -44, 36, -6, .9)
  const colliders = [
    ...baseColliders,
    [-74, 12, 2, 30, 24, 30, 0, true],
    [74, 12, 2, 30, 24, 30, 0, true],
  ]
  return {main:b, detail:d, colliders}
}

// A timber rooftop water tower: banded tank, conical roof, braced legs.
function waterTower(d, x, y, z, s = 1) {
  const wood = 0xa67c58, dark = 0x6e5138
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    d.rod('plain', [x + sx*2.6*s, y, z + sz*2.6*s], [x + sx*2.1*s, y + 4.4*s, z + sz*2.1*s],
      .22*s, {color:dark})
  d.rod('plain', [x-2.6*s, y+.4*s, z], [x+2.6*s, y+4*s, z], .14*s, {color:dark})
  d.rod('plain', [x+2.6*s, y+.4*s, z], [x-2.6*s, y+4*s, z], .14*s, {color:dark})
  d.cyl('plain', x, y + 7.4*s, z, 3.1*s, 2.7*s, 6*s, 14, {color:wood})
  for (const by of [5.2, 7.4, 9.6])
    d.cyl('steel', x, y + by*s, z, 3.18*s, 3.18*s, .28*s, 14, {color:0x4a4038})
  d.cyl('plain', x, y + 11.7*s, z, .3*s, 3.5*s, 2.6*s, 14, {color:0x84644a})
}

// A seated lion on its plinth, simplified to a readable silhouette:
// haunches, chest, mane, head, forelegs and paws, tail curled round.
function lion(d, x, y, z) {
  const stone = 0xf6eedd
  d.box('marble', x, y + 1.1, z, 3.4, 2.2, 6.4, {color:stone})        // plinth
  const by = y + 2.2
  d.sphere('marble', x, by + 1.5, z - 1.4, 1.35, 1.6, 1.9, {color:stone}) // haunches
  d.sphere('marble', x, by + 2.2, z + .7, 1.25, 2.1, 1.5, {color:stone})  // chest
  d.sphere('marble', x, by + 4.3, z + 1.1, 1.45, 1.6, 1.3, {color:0xe8dcbe}) // mane
  d.sphere('marble', x, by + 4.5, z + 1.9, .85, .95, .9, {color:stone})   // head
  for (const s of [-1, 1]) {
    d.cyl('marble', x + s*.75, by + 1.3, z + 1.9, .42, .48, 2.6, 8, {color:stone})
    d.box('marble', x + s*.75, by + .25, z + 2.7, .95, .5, 1.7, {color:stone}) // paw
  }
  d.rod('marble', [x + 1.3, by + .6, z - 2.6], [x + 1.5, by + .3, z + .6], .3,
    {color:stone})                                                        // tail
}

function nypl() {
  const b = new Builder(), d = new Builder()
  const tint = 0xffffff, trim = 0xe2d0a4
  // Terrace at reading-room floor level (1.8) and a hollow main
  // block: perimeter walls to the ceiling, upper mass above it,
  // glazed facade + doorway behind the portico (interiors).
  b.box('marble', 0, .9, 6, 120, 1.8, 44, {color:0xd8c8a6})          // terrace
  b.box('marble', 0, 22.15, 0, 112, 5.7, 34, {color:tint})            // upper mass
  const baseColliders = hollowBase(b, {w:112, d:34, ceil:19.3, roomW:88,
    bucket:'marble', color:tint})
  b.box('marble', 0, 25.8, 0, 116, 1.6, 37, {color:trim})              // cornice
  b.box('marble', 0, 28.4, -3, 70, 3.6, 24, {color:tint})          // attic
  // Portico: six columns, entablature and pediment on the show face.
  for (let i = 0; i < 6; i++)
    d.cyl('marble', -25 + i * 10, 13.2, 19.5, 1.15, 1.3, 22.8, 10, {color:0xffffff})
  d.box('marble', 0, 24.6, 19.5, 62, 1.6, 5, {color:0xffffff})
  for (const sd of [-1, 1])
    d.box('marble', sd * 15.5, 27.3, 19.5, 33, 1.1, 5.4, {color:0xf8f0da, rz:-sd * .115})
  d.box('marble', 0, 26.6, 18.6, 58, 2.6, 1.2, {color:0xf2e8ce}) // tympanum
  // Arched reading-room windows flanking the portico.
  for (const s of [-1, 1]) for (let i = 1; i < 4; i++) {
    const ax = s * (40 + i * 9.5)
    d.box('glow', ax, 15, 17.4, 5, 13, .7, {color:0xe8c088})
    d.cyl('glow', ax, 21.5, 17.4, 2.5, 2.5, .7, 12, {color:0xe8c088, rx:Math.PI/2})
    d.box('stone', ax, 16, 17.9, .45, 15, .4, {color:0x8a7a5c})
    d.box('stone', ax, 15, 17.9, 5, .45, .4, {color:0x8a7a5c})
  }
  // Entrance is the reading room's real glazed facade behind the
  // portico; steps up the terrace, lions on their plinths.
  for (let i = 0; i < 3; i++)
    d.box('marble', 0, 1.5 - i * .6, 28.9 + i * 1.8, 44 - i * 2, .6, 1.8,
      {color:0xeee2c6})
  for (let i = 0; i < 12; i++) for (const wy of [9, 19]) {
    const wx = -50 + i * 9.1
    if (Math.abs(wx) < 33 && wy === 19) continue
    if (Math.abs(wx) < 46 && wy === 9) continue // glazed reading-room facade
    d.box('plain', wx, wy, 17.3, 2.8, 4.6, .5, {color:0x39434f})
  }
  for (const sd of [-1, 1]) {
    d.cyl('steel', sd * 34, 13.8, 24, .16, .22, 24, 6, {color:0x9aa2ae})
    d.box('plain', sd * 34 + 2.6, 21.5, 24, 5.2, 2.8, .18,
      {color:sd < 0 ? 0x3a5a8c : 0xb84a3a, yaw:.3})
    d.cyl('marble', sd * 30, 2.5, 30, 4.6, 5.2, 1.4, 14, {color:0xe8dcbe})
    d.cyl('glass', sd * 30, 3.3, 30, 4.1, 4.1, .3, 14, {color:0x9fc4dc})
  }
  lion(d, -19, 1.8, 27)
  lion(d, 19, 1.8, 27)
  for (const sd of [-1, 1]) for (let i = 0; i < 3; i++)
    d.box('plain', sd * 56.3, 15, -10 + i * 10, .5, 5, 2.8, {color:0x39434f})
  waterTower(d, -42, 26.6, -6, .85)
  const colliders = [
    ...baseColliders,
    [0, 22.15, 0, 112, 5.7, 34, 0, true],
    [0, .9, 6, 120, 1.8, 44, 0, true],
    [0, .75, 28.9, 44, .9, 1.8, 0, true],
    [0, .45, 30.7, 42, .9, 1.8, 0, true],
    [0, .15, 32.5, 40, .9, 1.8, 0, true],
    [-19, 4.8, 27, 3.4, 6, 6.4, 0, false],
    [19, 4.8, 27, 3.4, 6, 6.4, 0, false],
  ]
  return {main:b, detail:d, colliders}
}

function brownstones() {
  const b = new Builder(), d = new Builder()
  const tints = [0xf0d0b8, 0xe4bda2, 0xf6dcc4, 0xdcb096, 0xecc6ac, 0xe8c2a6]
  const colliders = []
  for (let i = 0; i < 6; i++) {
    const x = -30 + i * 12, h = 15 + (i % 3) * 1.8, tint = tints[i]
    b.box('brick', x, h/2, 0, 11.6, h, 16, {color:tint})
    b.box('stone', x, h + .5, 1, 12.2, 1, 17.4, {color:0xa89076})     // cornice
    b.box('plain', x, h + 1.15, 0, 11.4, .3, 15.8, {color:0x3c3644})  // roof
    // Raised stoop with iron rails to the parlour door.
    for (let s = 0; s < 5; s++)
      d.box('stone', x - 3.4, .45 + s * .62, 12.6 - s * .95, 3.4, .9, 1.1,
        {color:0xe2d2ae})
    d.rod('steel', [x - 5.2, 1.6, 13.2], [x - 5.2, 4.6, 8.6], .09, {color:0x2c2c34})
    d.box('plain', x - 3.4, 5.6, 8.3, 2.2, 4.6, .5, {color:0x3a2c22}) // door
    // Tall parlour windows, lintels, and a bay on alternating houses.
    for (let f = 0; f < 3; f++) for (const wx of [1.8, 4.6]) {
      const wy = 5.4 + f * 4.4
      if (wy > h - 1.6) continue
      d.box('glow', x + wx - 1.6, wy, 8.25, 1.7, 3.1, .4, {color:0xecc890})
      d.box('stone', x + wx - 1.6, wy + 1.8, 8.3, 2.3, .45, .5, {color:0xe2d0a4})
    }
    if (i % 2 === 0)
      d.box('brick', x + 1.6, 4.2, 8.9, 5.6, 8.4, 1.9, {color:tint})   // bay window
    colliders.push([x, h/2, 0, 11.6, h, 16, 0, true])
  }
  for (let f = 0; f < 3; f++) {
    const fy = 4.6 + f * 4.4
    d.box('steel', 6, fy, 9.6, 9, .35, 2.6, {color:0x2e2e36})
    d.rod('steel', [1.8, fy + 1.1, 10.8], [10.2, fy + 1.1, 10.8], .07, {color:0x2e2e36})
    if (f < 2) d.rod('steel', [9.6, fy + .2, 9.6], [3, fy + 4.4, 9.6], .09,
      {color:0x2e2e36})
  }
  waterTower(d, -18, 17.4, -2, .8)
  waterTower(d, 18, 16.2, -3, .7)
  return {main:b, detail:d, colliders}
}

function liberty() {
  const b = new Builder(), d = new Builder()
  const patina = 0x63b294, patinaDark = 0x4f9478, stone = 0xf4e8cc
  // Island, star-fort walls and the great pedestal. Local y=0 is the
  // street datum; the water sits at -3, so the island rises from -4.
  b.cyl('plain', 0, -2.4, 0, 46, 52, 3.6, 24, {color:0x86b06a})
  b.cyl('stone', 0, 1.2, 0, 30, 33, 4.4, 11, {color:0xe0d0aa})
  b.box('stone', 0, 8, 0, 24, 10, 24, {color:stone})
  b.box('stone', 0, 14.5, 0, 19, 3.4, 19, {color:0xe6d4a8})
  b.loft('stone', rectRing(8.5, 8.5), 16, rectRing(6.4, 6.4), 40, {color:stone})
  b.box('stone', 0, 41.6, 0, 15, 3.2, 15, {color:0xe6d4a8})
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++)
    d.box('glow', s * (i - 1) * 4.4, 30, 7.6 - Math.abs(i - 1) * .4, 1.8, 4.4, .5,
      {color:0xecc890})
  // The figure: flared robe, torso, raised torch arm, tablet, crown.
  const robe = [[-6.4,-4.6],[5.2,-5.4],[6.8,2.5],[3.4,5.6],[-3.8,5.2],[-7,1.5]]
  b.loft('patina', robe, 43, robe.map(([x, z]) => [x * .52, z * .52]), 68,
    {color:patina})
  b.cyl('patina', .4, 72.5, .4, 2.5, 3.3, 9.5, 12, {color:patina})    // torso
  d.box('patina', -1.2, 66, 3.4, 5.6, 9, 1.1, {color:patinaDark, rz:.22}) // robe fold panel
  for (const fx of [-3.6, -1.2, 1.4, 3.8])
    d.rod('patina', [fx, 44, 4.6 - Math.abs(fx) * .35], [fx * .45, 67, 2.6], .42,
      {color:patinaDark})
  d.rod('patina', [2.2, 75.5, .6], [6.8, 85.5, 1.6], 1.05, {color:patina}) // raised arm
  d.rod('patina', [-2.4, 74.5, .8], [-5.6, 69.5, 2.8], .95, {color:patina})
  d.box('patina', -6.4, 68.6, 3.2, 4.6, 6.2, .9, {color:patinaDark, rz:.3, yaw:.4}) // tablet
  d.sphere('patina', .4, 79.8, .5, 1.95, 2.2, 2, {color:patina})    // head
  for (let i = 0; i < 7; i++) {                                        // crown spikes
    const a = (i / 6 - .5) * 2.1
    d.rod('patina', [.4 + Math.sin(a) * 2, 81.2, .5 + Math.cos(a) * .9],
      [.4 + Math.sin(a) * 4.1, 85.4, .5 + Math.cos(a) * 1.6], .34, {color:patina})
  }
  d.cyl('steel', 7.1, 87.6, 1.7, 1.7, .8, 2.6, 10, {color:0x8a6a3a})   // torch cup
  d.sphere('glow', 7.1, 90.4, 1.7, 1.25, 1.9, 1.25, {color:0xffc45e})  // flame
  const colliders = [
    [0, 8, 0, 24, 16, 24, 0, true],
    [0, 29, 0, 16, 26, 16, 0, false],
    [0, 43, 0, 15, 2, 15, 0, true],
    [0, 62, 0, 11, 38, 11, 0, false],
  ]
  return {main:b, detail:d, colliders}
}

// ---- reserved-plaza dressing ---------------------------------------
// The backdrop blocks under these landmarks are reserved as paved
// plazas (world/manhattan/island.js landmarkSlots) so no shop row
// blocks a street door -- but bare paving read as a hole in the
// city. Dress each plaza with the sourced NYC props already in the
// game (Polyfork cart/newsstand/scaffold, Sketchfab LOD trash/
// hydrant/dumpster; props.js) in flanking clusters, plus a brick/
// stone paving medallion on the door axis from the sourced PBR
// sets. Everything sits south of the footprint front and clear of
// the door axis, so walk-ins stay walkable; colliders are present
// whether or not the lazy prop chunk has landed.
// door/front mirror interiors.js LANDMARK_INTERIORS sunset sites.
export const PLAZA_SPECS = [
  {id:'grand-central', doorX:175, doorZ:-731, frontZ:-733, halfW:59, scaffold:true},
  {id:'nypl', doorX:-430, doorZ:-719, frontZ:-728, halfW:56, scaffold:true},
  {id:'empire-state', doorX:575, doorZ:-1161, frontZ:-1163, halfW:56, scaffold:true},
  {id:'chrysler', doorX:1000, doorZ:-1197, frontZ:-1199, halfW:31},
  {id:'flatiron', doorX:-170, doorZ:-814, frontZ:-817, halfW:34},
  {id:'brownstones', doorX:-545, doorZ:-731, frontZ:-731, halfW:36},
  {id:'brownstones-e', doorX:335, doorZ:-731, frontZ:-731, halfW:36},
  {id:'one-wtc', doorX:-760, doorZ:-966, frontZ:-969, halfW:31},
]
const PLAZA_PROP_SIZE = { // [w,h,d], as props.js solid table
  cart:[1.9,2.33,2.03], newsstand:[2.5,2.3,1.65],
  lodTrash:[.86,.96,.86], lodHydrant:[.48,1.1,.48],
  lodDumpster:[1.45,1.48,2.13], scaffold:[4,3,2],
}
export function plazaPlacements() {
  const out=[]
  PLAZA_SPECS.forEach((s,i)=>{
    const put=(kind,x,z,yaw=0)=>out.push({plaza:s.id,kind,x,z,yaw,
      size:PLAZA_PROP_SIZE[kind]})
    for (const sd of [-1,1]) {
      // Flanking cluster: a cart/newsstand trading to the plaza,
      // trash and hydrant at the kerb line, a second trash deeper.
      put((i+(sd>0?1:0))%2?'newsstand':'cart',
        s.doorX+sd*13, s.frontZ+7.5, sd*-.12)
      put('lodTrash', s.doorX+sd*8.5, s.frontZ+5)
      put('lodHydrant', s.doorX+sd*20, s.frontZ+5.5)
      if (s.halfW>=34) put('lodTrash', s.doorX+sd*23, s.frontZ+11)
      if (s.halfW>=50) {
        put('lodDumpster', s.doorX+sd*29, s.frontZ+6, Math.PI/2)
        // Second trading cluster on the wide plazas so the reserved
        // block reads as a lived-in forecourt, not bare paving.
        put((i+(sd>0?0:1))%2?'newsstand':'cart',
          s.doorX+sd*41, s.frontZ+13, sd*-.2)
        put('lodTrash', s.doorX+sd*36, s.frontZ+10)
      }
    }
    if (s.scaffold)
      put('scaffold', s.doorX-(s.halfW-9), s.frontZ+4)
  })
  return out
}

const BUILDERS = {
  'empire-state':empireState, 'chrysler':chrysler, 'one-wtc':oneWtc,
  'flatiron':flatiron, 'grand-central':grandCentral, 'nypl':nypl,
  'brownstones':brownstones, 'brownstones-e':brownstones, 'liberty':liberty,
}

// Build every landmark for a city into one group. Pure of ctx/document
// (canvas textures fall back to flat tints in node), so tests can count
// triangles, draw calls and colliders without a browser.
export function buildLandmarks(city = 'sunset') {
  const placements = landmarkPlacements(city)
  // No placements (Manhattan models its own): make no materials
  // either. makeMaterials() fetches the brick/concrete PBR sets
  // (~0.75 MB of KTX2) the moment it runs, for buildings that
  // will never be built.
  const materials = placements.length ? makeMaterials() : null
  const group = new T.Group()
  group.name = 'expansion-landmarks'
  const items = []
  let tris = 0, drawCalls = 0
  for (const place of placements) {
    const built = BUILDERS[place.id]()
    const main = built.main.build(materials, place.id)
    const detail = built.detail.build(materials, `${place.id}-detail`)
    const holder = new T.Group()
    holder.name = place.id
    holder.position.set(place.x, STREET_Y, place.z)
    holder.rotation.y = place.yaw
    holder.add(main.group, detail.group)
    group.add(holder)
    tris += main.tris + detail.tris
    drawCalls += main.drawCalls + detail.drawCalls
    // Colliders to world space (yaw about the placement point).
    const cos = Math.cos(place.yaw), sin = Math.sin(place.yaw)
    const colliders = built.colliders.map(([x, y, z, w, h, d, yaw, roof]) => ({
      x:place.x + x * cos + z * sin,
      y:STREET_Y + y,
      z:place.z - x * sin + z * cos,
      w, h, d, yaw:yaw + place.yaw, roof:!!roof,
    }))
    items.push({place, holder, detailGroup:detail.group, colliders,
      tris:main.tris + detail.tris,
      drawCalls:main.drawCalls + detail.drawCalls, detailOn:true})
  }
  return {group, materials, items, tris, drawCalls,
    colliders:items.flatMap(i => i.colliders)}
}

let nextId = 920001

export function createLandmarks(ctx, {motor} = {}) {
  const city = ctx?.island ? 'manhattan' : 'sunset'
  const built = buildLandmarks(city)
  ctx?.scene?.add(built.group)
  ctx?.freezeStatic?.(built.group)
  if (ctx) ctx.landmarks = built

  // Solid where it matters: major masses ride ctx.movers (the channel
  // interiors/helicopter use), filtered to the player's neighbourhood
  // so the motor never scans the whole skyline.
  const shapes = built.colliders.map(c => ({
    id:nextId++, x:c.x, y:c.y, z:c.z, w:c.w, h:c.h, d:c.d, yaw:c.yaw,
    vx:0, vy:0, vz:0, tag:'building', grip:true, roof:c.roof, player:true,
  }))
  // Reserved-plaza dressing (Sunset only; Manhattan models its own
  // squares). Paving medallions land at once from the sourced PBR
  // sets; the sourced prop meshes fill in when their lazy chunk
  // arrives. Colliders ride the same movers channel from the start.
  const plazaGroup = new T.Group(); plazaGroup.name='landmark-plazas'
  const placements = city==='sunset' ? plazaPlacements() : []
  const plazaGroups = new Map()
  let plazaPlaced = 0
  if (placements.length) {
    built.group.add(plazaGroup)
    const medallion=(spec,r,mat,y)=>{
      const m=mat.clone(); m.vertexColors=false
      // Lift the sourced PBR tints so the medallion reads as paving
      // inlay at night instead of a dark hole in the plaza.
      if (m.color) m.color.multiplyScalar(1.9)
      if (m.emissive&&m.map) { m.emissive.setRGB(1,1,1)
        m.emissiveMap=m.map; m.emissiveIntensity=.32 }
      if (m.map) { m.map=cloneAdopted(m.map); m.map.repeat.set(3,3)
        m.map.wrapS=m.map.wrapT=T.RepeatWrapping; m.map.needsUpdate=true
        if (m.emissiveMap) m.emissiveMap=m.map }
      const mesh=new T.Mesh(new T.CircleGeometry(r,40),m)
      mesh.rotation.x=-Math.PI/2
      mesh.position.set(spec.doorX,y,spec.frontZ+9.5)
      mesh.receiveShadow=true
      return mesh
    }
    for (const spec of PLAZA_SPECS) {
      const g=new T.Group(); g.name='plaza:'+spec.id
      const r=spec.id==='flatiron'?5.5:7
      g.add(medallion(spec,r,built.materials.brick,STREET_Y+.23))
      g.add(medallion(spec,r*.66,built.materials.stone,STREET_Y+.245))
      g.visible=false
      plazaGroup.add(g); plazaGroups.set(spec.id,{group:g,spec,on:false})
    }
    for (const pl of placements) {
      const [w,h,d]=pl.size
      shapes.push({id:nextId++,x:pl.x,y:STREET_Y+.15+h/2,z:pl.z,w,h,d,
        yaw:pl.yaw,vx:0,vy:0,vz:0,tag:'nyc-prop',grip:pl.kind==='scaffold',
        roof:true,player:true})
    }
    loadNycProps().then(geos=>{
      if (!geos) return
      for (const pl of placements) {
        const prop=makeNycProp(pl.kind)
        if (!prop) continue
        prop.position.set(pl.x,STREET_Y+.15,pl.z) // pavement level
        prop.rotation.y=pl.yaw
        plazaGroups.get(pl.plaza)?.group.add(prop)
        plazaPlaced++
      }
      ctx?.freezeStatic?.(plazaGroup)
    }).catch(()=>{})
  }
  // Merged geometry and facade atlases drop their CPU copies on
  // upload; PBR images register when they land (pbrTex).
  releaseRoot = built.group
  releaseStatic(built.group)
  if (ctx && shapes.length) {
    const before = ctx.movers
    // movers runs every physics tick: cache the neighbourhood list
    // (built with a 60 m margin, rebuilt after 48 m of travel, so it
    // is always a superset of the 420 m box) and reuse the output
    // array -- geometry.update copies what it needs synchronously.
    let near = shapes, anchorX = Infinity, anchorZ = Infinity
    const out = []
    ctx.movers = (t, p) => {
      if (!p) near = shapes
      else if (Math.abs(p.x-anchorX) > 48 || Math.abs(p.z-anchorZ) > 48) {
        anchorX = p.x; anchorZ = p.z
        near = shapes.filter(sh => Math.abs(sh.x-p.x) < 480 &&
          Math.abs(sh.z-p.z) < 480)
      }
      out.length = 0
      if (before) for (const sh of before(t, p)) out.push(sh)
      for (const sh of near) out.push(sh)
      return out
    }
  }

  const glowMats = built.materials
    ? [built.materials.limestone, built.materials.glass] : []
  let lastLamp = -1
  function step(dt, player, lamp = 0) {
    // Night: lit windows and the glow bucket fade in with the lamps.
    if (built.materials && Math.abs(lamp - lastLamp) > .01) {
      lastLamp = lamp
      for (const m of glowMats) m.emissiveIntensity = lamp * .7
      const g = .16 + lamp * .66
      built.materials.glow.color.setRGB(g, g, g)
    }
    if (!player) return
    // Plaza dressing is street furniture: draw it inside 260 m.
    for (const entry of plazaGroups.values()) {
      const dist=Math.hypot(player.x-entry.spec.doorX,
        player.z-entry.spec.frontZ)
      const on=detailVisible(dist,260,entry.on)
      if (on!==entry.on) { entry.on=on; entry.group.visible=on }
    }
    for (const item of built.items) {
      const dist = Math.hypot(player.x - item.place.x, player.z - item.place.z)
      const on = detailVisible(dist, item.place.detail, item.detailOn)
      if (on !== item.detailOn) {
        item.detailOn = on
        item.detailGroup.visible = on
      }
    }
  }
  // Start in the dusk state the game opens in.
  step(0, null, .45)

  return {
    city, group:built.group, items:built.items, shapes, step,
    plaza:{group:plazaGroup,placements,
      get placed(){return plazaPlaced}},
    stats:{tris:built.tris, drawCalls:built.drawCalls,
      colliders:shapes.length, landmarks:built.items.length,
      plazaProps:placements.length},
  }
}


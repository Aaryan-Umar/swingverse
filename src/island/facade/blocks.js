// The walk-ups, lofts and prewar blocks drawn by the city's own block
// engine (world/borough/build.js), as its walk-up streets are. Only the
// data is the island's: each traced block of the island plan (plan.js) is
// one of the engine's blocks, its buildings' tiers the block's masses as
// polygons (a building outside any traced block is a block of its own),
// with which faces front a street read from the block's outline. The engine
// lays out the walls (on the island's lit-window shader, with the engine's
// own bays), the roofs and their copings; its programs dress them: the
// ironwork (fire escapes to stand on, sills, window boxes and units), the
// timber tanks (world/blocks/tanks.js), the attics' and the Manhattan
// quarter's roofs. What it draws comes back in its sheets and goes into the
// tile's layers by reach, as the facade kit's does; its boxes join the
// facades' collision.
import {Batch} from '../../world/batch.js'
import {build} from '../../world/borough/build.js'
import {Block} from '../../world/borough/plan.js'
import {bays} from '../../world/borough/fronts.js'
import {iron} from '../../world/borough/iron.js'
import {attic} from '../../world/borough/attic.js'
import {rooftops} from '../../world/manhattan/rooftops.js'
import {tanks} from '../../world/blocks/tanks.js'
import {tank as atticTank} from '../../world/borough/attic/tank.js'
import {pediment} from '../../world/blocks/ornament.js'
import {shop} from '../../world/borough/shop.js'
import {yards} from '../../world/borough/yards.js'
import {fresco as boroughFresco,sites as boroughSites} from '../../world/borough/fresco.js'
import {commerce} from '../../world/manhattan/commerce.js'
import {fresco as quarterFresco} from '../../world/manhattan/fresco.js'
import {alleys} from '../../world/manhattan/alleys.js'
import {cafe} from '../../world/manhattan/fixtures/cafe.js'
import {WALKUP,LOFT,PREWAR} from '../classify.js'
import {area,inside,reverse} from '../polygon.js'
import {PARTY} from '../format.js'
import {random} from '../style.js'
import {turned} from './lots.js'
import {trades} from './shoplights.js'
import {crownSite} from './crowns.js'
import {tier} from './kit.js'
import {into,spent} from './index.js'
import {free} from '../../render/free.js'

// The families the engine draws; the uptown adapter (index.js) keeps the
// setback, modern and supertall towers, the civic and housing blocks.
export const ENGINE = new Set([WALKUP,LOFT,PREWAR])

// Each band's district, as the engine's programs know them: the inks,
// slates and roof uses, how often a block wears its escapes (bands as in
// index.js: 0 the Financial District ... 7 the far north).
const DISTRICTS = ['bourse','slip','press','garden','orchestra','college','press','mint']
// Where the Manhattan quarter's roof programs stand, by band; the others
// take the attics' (the borough's).
const QUARTER = new Set([0,1,3,4])
// The island's fire escapes, as thick as Manhattan's tenement streets
// carry them (world/borough/iron.js p.escapes): the share of an old front
// that wears one, by family, denser in the Village and the Lower East
// Side and in Harlem; the lot each stands on (a tenement's 25 ft, an
// apartment house's wider); the storeys a front stands under one (the
// island's walk-ups are built tall; a prewar block's side street wall
// carries them higher than its avenue front).
const DENSE = new Set([2,6])
const ESCAPES = {[WALKUP]:[.92,.82],[PREWAR]:[.75,.62],[LOFT]:[.62,.5]}
const LOT = {[WALKUP]:8.5,[PREWAR]:12,[LOFT]:12}
const ROOMS = {avenue:24,side:40}
// The old fronts' cornices, as deep as the island's tall walls read them
// (the engine's roof edge, borough/shell.js, at m.lip), and the share of
// street fronts that raise one of the city's parapets over it
// (blocks/ornament.js): a carved pediment on a tenement, a stepped one
// on a loft.
const CORNICE = {[WALKUP]:1.05,[PREWAR]:1.15,[LOFT]:.8}
const PARAPET = {[WALKUP]:['crown',.3],[LOFT]:['step',.35]}
// A cornice this deep collides where it is drawn: the engine's roof edge
// (borough/shell.js), its slab as deep as the storey allows.
const SHELF = {least:1,slab:.42,reach:1.1,back:.3}
// The painted walls: the share of blocks with one, and the addresses of
// the Manhattan quarter's hung pictures (world/manhattan/fresco.js keys
// them by its blocks' k, n), one of which a block of the quarter takes.
const PICTURES = {borough:.3,quarter:.3}
const HUNG = [[0,0],[1,0],[2,0],[3,0],[5,0],[7,0],[8,0],[9,0],[14,0],[15,0],[0,1],[2,1],[5,1],[6,1],[8,1],[9,1],[10,1],[14,1],
  [0,2],[3,2],[5,2],[7,2],[8,2],[10,2],[11,2],[12,2],[14,2],[1,3],[2,3],[4,3],[5,3],[7,3],[9,3],[12,3],[14,3],[15,3],
  [0,4],[3,4],[4,4],[7,4],[8,4],[9,4],[10,4],[11,4],[12,4],[13,4],[15,4],[1,5],[3,5],[6,5],[9,5],[11,5],[14,5],[15,5]]
// The layers the decorators draw on their own sheets, as the island's page
// names their materials (facade/materials.js), by the programs' family.
const SHEETS = {quarter:{commerce:'commerce',fresco:'quarter fresco',fixtures:'fixtures'},borough:{letter:'borough letter',fresco:'borough fresco'}}
export function sheetLayer(name) {
  return Object.values(SHEETS).some(o => Object.values(o).includes(name))
}
// The pavement and the city's shop spill (world/street/paving.js), as the
// island's lit bays take them.
const KERB_TOP = -19.05, SPILL = [1,.78,.506]
// The old walk-ups and lofts whose street floors trade though the survey
// lists them as homes: as many as the island's shopping streets run, more
// in the Village, the Lower East Side and Harlem.
const SHOPS = {dense:.72,other:.48}
function storefronts(b,s) {
  if (b.year && b.year >= 1935) return false
  const u = (((b.id*2654435761) ^ 0x2f6b1c3d) >>> 0)/4294967296
  return u < (DENSE.has(s.band) ? SHOPS.dense : SHOPS.other)
}
// The quarter's back-court scenes (world/manhattan/alleys.js), by band.
const COURTS = {0:'bourse',1:'seaport',3:'battery',4:'orchestra'}
const STREET_OUT = 4
// The city's own block, for the ironwork's share of a street.
const ADDRESS = 56
const BASE = -19.25
// The engine's nearest detail stage the island builds (see finish).
const FINEST = 60
// On the light setting the ironwork keeps its stages from 135 m out: the
// escapes' treads, rails and window boxes, not their corbels, balconies
// and bolts, which are most of its weight in a tile.
const IRON_LOW = 100
// A box narrower than this two ways is a fitting, not a mass.
const SHADE_LEAST = 1.5
// The height of an escape landing's railing (world/borough/iron/landings.js).
const RAIL = 1.01

const hex = c => Math.round(c[0]*255) << 16 | Math.round(c[1]*255) << 8 | Math.round(c[2]*255)
const rgb = c => [(c >> 16 & 255)/255,(c >> 8 & 255)/255,(c & 255)/255]

// The plan's blocks near a tile, by a coarse grid of their bounds.
export const GRID = 256
export function planIndex(plan) {
  if (!plan) return null
  const cells = new Map()
  plan.blocks.forEach((block,k) => {
    const o = block.outline
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0,o[i]); x1 = Math.max(x1,o[i]); z0 = Math.min(z0,o[i+1]); z1 = Math.max(z1,o[i+1]) }
    block.box = [x0,z0,x1,z1]
    for (let i = Math.floor(x0/GRID); i <= Math.floor(x1/GRID); i++) for (let j = Math.floor(z0/GRID); j <= Math.floor(z1/GRID); j++) {
      const key = i*65536+j
      if (!cells.has(key)) cells.set(key,[])
      cells.get(key).push(k)
    }
  })
  return {at(x,z) {
    for (const k of cells.get(Math.floor(x/GRID)*65536+Math.floor(z/GRID)) ?? []) {
      const b = plan.blocks[k].box
      if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inside([plan.blocks[k].outline],x,z)) return k
    }
    return -1
  }}
}

// A ring as the engine's polygon takes it, wound so it keeps the order
// (each face k the ring's edge k), without points closer than 5 cm; with
// the edge flags that go with it.
function wind(ring,flags) {
  let r = ring, f = flags
  // The engine reverses a ring whose sum of x*v-u*z is positive.
  let s = 0
  for (let i = 0; i < r.length; i += 2) { const j = (i+2)%r.length; s += r[i]*r[j+1]-r[j]*r[i+1] }
  if (s > 0) {
    const n = r.length/2
    r = reverse(r)
    if (f) f = Array.from({length:n},(_,k) => f[(2*n-2-k)%n])
  }
  const points = [], edges = []
  const n = r.length/2
  for (let k = 0; k < n; k++) {
    const q = (k+1)%n
    if (Math.hypot(r[2*q]-r[2*k],r[2*q+1]-r[2*k+1]) < .05) continue
    points.push([r[2*k],r[2*k+1]])
    edges.push(f ? f[k] : 0)
  }
  return {points,edges}
}

// Whether the roof the engine fans out from the middle of its points
// covers the ring and no more.
function fans(points) {
  let cx = 0, cz = 0
  for (const [x,z] of points) { cx += x; cz += z }
  cx /= points.length; cz /= points.length
  let sign = 0
  for (let i = 0; i < points.length; i++) {
    const [ax,az] = points[i], [bx,bz] = points[(i+1)%points.length]
    const c = (ax-cx)*(bz-cz)-(az-cz)*(bx-cx)
    if (Math.abs(c) < 1e-6) continue
    if (!sign) sign = Math.sign(c)
    else if (Math.sign(c) !== sign) return false
  }
  return true
}

// Whether a building of the families wears the tenements' and prewar
// blocks' timber tank roof (world/blocks/tanks.js): an old masonry roof
// near its box, as the old tank roofs stood, by its family's odds. rings:
// its top tier; yaw: its frame's. Returns the roof's box in its turned
// frame, or null. The same for every caller (the raised tanks keep off it).
export function tankRoof(b,rings,yaw) {
  if (!ENGINE.has(b.family) || rings.length !== 1) return null
  const real = b.real ?? b.height, old = !b.year || b.year < 1946
  const f = turned(rings[0],yaw)
  const ring = f.local(rings[0])
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (let i = 0; i < ring.length; i += 2) { u0 = Math.min(u0,ring[i]); u1 = Math.max(u1,ring[i]); v0 = Math.min(v0,ring[i+1]); v1 = Math.max(v1,ring[i+1]) }
  const fill = Math.abs(area(ring))/((u1-u0)*(v1-v0) || 1)
  if (fill < .86 || Math.min(u1-u0,v1-v0) < 7) return null
  const chance = b.family === WALKUP ? (real >= 12 && b.area > 90 ? .6 : 0) :
    b.family === PREWAR ? (real >= 16 && real < 110 ? .82 : 0) : old && real >= 14 ? .58 : .15
  return old && random((b.id ^ 0x5bd1e995) >>> 0)() < chance ? {f,u0,u1,v0,v1} : null
}

// The tile's engine. add() each building of the families, then finish().
// walls: the tile's wall layer; direct(name): the facade kit's layer for a
// tier; tiers: the tiers this pass builds; streetAt(x,z,nx,nz): whether a
// face of a building outside the plan looks onto a street; avenueAt: onto
// an avenue.
export function blockEngine({walls,direct,tiers,reach,plan = null,streetAt = () => false,avenueAt = () => false,low = false}) {
  const wanted = new Set(tiers ?? ['coarse','wide','mid','near','close'])
  const sites = new Map()
  const solids = [], lights = [], contacts = [], markers = []
  let alone = 0
  // The stage the engine's blocks stand on: boxes as the island takes them.
  const stage = {
    low,parkLife:[],
    material:() => ({}),
    solid(x,y,z,w,h,d,o = {}) {
      if (o.player === false || o.grip === false && o.tag !== 'awning' && o.tag !== 'parapet') return
      if (!(w > .05 && h > .05 && d > .05)) return
      // A fire escape's landing (world/borough/iron.js) collides up to its
      // railing, so a body stands on and runs into the iron it sees.
      if (o.tag === 'balcony') { y += RAIL/2; h += RAIL }
      // The ironwork, parapets and fittings cast no shadow from afar: only
      // a box broad both ways joins the tile's shade shell (build.js).
      const fitting = o.tag === 'balcony' || o.tag === 'parapet' || o.tag === 'awning' || [w,h,d].filter(v => v < SHADE_LEAST).length > 1
      solids.push([x,y,z,w,h,d,o.yaw ?? 0,o.r ?? 0,0,fitting ? 1 : 0])
    },
    light(x,y,z,radius,color,intensity = 1) { lights.push(0,x,y,z,radius,color,intensity) },
    glow(x,y,z,radius,color,intensity = 1) { lights.push(1,x,y,z,radius,color,intensity) },
    // The resting shade under the street floors' steps and stands, laid
    // once, with the tile's base (render/light.js restingShade).
    contact(x,y,z,w,d,alpha = .45,yaw = 0) { if (wanted.has('coarse')) contacts.push(x,y,z,w,d,alpha,yaw) },
    tick() {}
  }
  function siteFor(b,band,x,z) {
    const k = plan?.index?.at(x,z) ?? -1
    const key = k >= 0 ? 'b'+k : 'a'+alone++
    if (!sites.has(key)) {
      let outline = k >= 0 ? plan.blocks[k].outline : null
      sites.set(key,{key,outline,band,list:[],seed:k >= 0 ? (k*2654435761 ^ 0x5bd1e995) >>> 0 : (b.id ^ 0x27d4eb2f) >>> 0})
    }
    return sites.get(key)
  }
  return {
    // A prewar tower that takes a crown stays the facade kit's.
    takes:(b,st) => ENGINE.has(b.family) && !crownSite(b,st),
    // b: the building record; st: its style; tiers: [{rings,edges,top}];
    // returns, for each tier, whether the engine draws its roof.
    add(b,st,band,tiers) {
      const [x,z] = [tiers[0].rings[0][0],tiers[0].rings[0][1]]
      let cx = 0, cz = 0
      const r0 = tiers[0].rings[0]
      for (let i = 0; i < r0.length; i += 2) { cx += r0[i]; cz += r0[i+1] }
      cx /= r0.length/2; cz /= r0.length/2
      const site = siteFor(b,band,inside([r0],cx,cz) ? cx : x,inside([r0],cx,cz) ? cz : z)
      const roofs = tiers.map((t,k) => t.rings.length === 1 && fans(wind(t.rings[0],null).points))
      site.list.push({b,st,tiers,roofs})
      return roofs
    },
    // A tower the facade kit draws: only its roof is the engine's to
    // dress (its top tier a mass with no walls and the island's lid).
    // penthouse: {x,z,w,d,h,yaw} of the box the island stands on it, kept clear.
    addRoof(b,st,band,tiers,penthouse = null) {
      const top = tiers.at(-1), r0 = top.rings[0]
      let cx = 0, cz = 0
      for (let i = 0; i < r0.length; i += 2) { cx += r0[i]; cz += r0[i+1] }
      cx /= r0.length/2; cz /= r0.length/2
      const site = siteFor(b,band,cx,cz)
      site.list.push({b,st,tiers,roofs:tiers.map(() => false),roofOnly:true,penthouse})
    },
    // Runs the engine over the tile's blocks: what it draws joins walls,
    // decks, the kit's tier layers and the tile's trim; its boxes and
    // lights come back.
    finish({decks,solid,layers}) {
      if (!sites.size) return {solids,lights,contacts,markers}
      const order = [...sites.values()]
      // One band a tile: the quarter's programs or the borough's.
      const sheets = SHEETS[QUARTER.has(order[0].band) ? 'quarter' : 'borough']
      const own = new Map()
      function* place(ctx) {
        for (const s of order) yield block(ctx,s,own)
      }
      const out = build(stage,{
        name:'Island',
        sites:ctx => place(ctx),
        fronts:() => ({material:null,finish:null,wall:(f,a,p) => wall(f,p,own.get(p))}),
        materials:() => ({iron:{},decks:{},letter:{},commerce:{},fresco:{},fixtures:{}}),
        decorate:p => decorate(p,own.get(p)),
        collect:result => result
      })
      // The roofs the engine fans out, but for those the island lids.
      // Sections and masses line up one to one (a roof section a mass,
      // no paving: pave is false); if they ever do not, keep every
      // section rather than none — dropping them all left every fanned
      // roof in the tile a hollow parapet ring. The island's lid sits
      // a hair below the fan either way (build.js).
      const keep = [], masses = out.blocks.flatMap(p => p.masses)
      const sections = out.layers.decks?.sections ?? []
      if (sections.length === masses.length) sections.forEach((s,i) => { if (!masses[i].lidded) keep.push(s) })
      else keep.push(...sections)
      if (wanted.has('coarse')) {
        const g = out.layers.decks?.b.indexCount ? out.layers.decks.b.geometry(true) : null
        if (g) {
          const index = g.index, list = []
          for (const s of keep) for (let i = s.start; i < s.end; i++) list.push(index.array[i])
          g.setIndex(list)
          free(index.array)
          const from = decks.n
          into(decks,g,true)
          // The roof's felt is the island's: no flashing distance in its corners.
          decks.uv.fill(.5,2*from,2*decks.n)
        }
        const s = out.layers.solid?.b
        if (s?.indexCount) into(solid,s.geometry(true),true)
        // The decorators' own sheets seen as far as the tile.
        for (const [layer,name] of Object.entries(sheets)) {
          const b = out.layers[layer]?.b
          if (!b?.indexCount) continue
          const g = b.geometry(true)
          g.computeBoundingSphere()
          layers.push({name,geometry:g,reach:Infinity,shadow:false})
        }
      }
      // The ranged drawings into the tiers' layers.
      const batches = new Map()
      for (const p of out.blocks) for (const item of p.draws) {
        if (item.range === Infinity) continue
        // The engine's finest stage (bolts, catches, the rungs' ends) is
        // today's to stream within 40 m of the eye; a tile builds its close
        // tier whole, so the island leaves it out.
        if (item.range < FINEST) continue
        const name = tier(item.range)
        if (!wanted.has(name)) continue
        if (low && item.iron && item.range < IRON_LOW) continue
        const sheet = sheets[item.layer]
        if (item.layer !== 'solid' && item.layer !== 'iron' && !sheet) continue
        const key = sheet ? 'sheet '+item.layer+' '+name : item.layer === 'iron' ? 'iron '+(name === 'close' ? 'close' : 'near') : name
        let b = batches.get(key)
        if (!b) batches.set(key,b = new Batch())
        b.push(p.x,0,p.z)
        if (item.face) b.push(item.face.x,0,item.face.z,item.face.yaw)
        item.draw(b)
        if (item.face) b.pop()
        b.pop()
      }
      // The far tanks, with the tile's own solid: seen as far as the tile.
      if (wanted.has('coarse')) {
        const far = new Batch()
        for (const p of out.blocks) for (const t of own.get(p)?.far ?? []) {
          far.push(t.x,t.y,t.z)
          atticTank(far,{m:{color:0x7a5a50},district:'',shade:null},t.j,Infinity)
          far.pop()
        }
        if (far.indexCount) into(solid,far.geometry(true),true)
        far.drop()
      }
      for (const p of out.blocks) for (const pre of own.get(p)?.prebuilt ?? []) {
        const name = tier(pre.range)
        // Drawn with every part of the tile; given back where this part
        // leaves it out.
        if (pre.range === Infinity ? !wanted.has('coarse') : !wanted.has(name)) { spent(pre.geometry); continue }
        into(pre.range === Infinity ? solid : direct(name),pre.geometry,true)
      }
      for (const [key,b] of batches) {
        if (!b.indexCount) { b.drop(); continue }
        const g = b.geometry(true)
        // The page sends a layer's buffers before it first culls it: its
        // sphere goes with it.
        g.computeBoundingSphere()
        if (key.startsWith('sheet ')) {
          const [,layer,name] = key.split(' ')
          layers.push({name:sheets[layer],geometry:g,reach:reach[name],shadow:false})
        } else if (key.startsWith('iron')) layers.push({name:'iron',geometry:g,reach:key.endsWith('close') ? reach.close : reach.near,shadow:false})
        else into(direct(key),g,true)
      }
      // The engine's own sheets are copied by now, or not this part's to
      // send: their chunks go back (world/batch.js).
      for (const l of Object.values(out.layers)) l?.b?.drop()
      return {solids,lights,contacts,markers}
    }
  }

  // One of the engine's blocks: the plan block's (or the lone building's)
  // buildings as its masses.
  function block(ctx,s,own) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (const {tiers} of s.list) {
      const r = tiers[0].rings[0]
      for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0,r[i]); x1 = Math.max(x1,r[i]); z0 = Math.min(z0,r[i+1]); z1 = Math.max(z1,r[i+1]) }
    }
    const p = new Block(ctx,1000,1000,DISTRICTS[s.band] ?? 'mint',{x:x0,z:z0,width:x1-x0,depth:z1-z0,pave:false,seed:s.seed})
    p.benches = []
    p.cafe = []
    p.carts = []
    const local = {site:s,buildings:[],prebuilt:[],far:[]}
    own.set(p,local)
    // A face fronts a street where the ground a few metres out of it is
    // outside the block (or, alone, where the island's streets say so).
    const street = ({x,z,nx,nz}) => {
      const wx = p.x+x+nx*STREET_OUT, wz = p.z+z+nz*STREET_OUT
      return s.outline ? !inside([s.outline],wx,wz) : streetAt(p.x+x,p.z+z,nx,nz)
    }
    for (const {b,st,tiers,roofs,roofOnly,penthouse} of s.list) {
      const masses = []
      let base = BASE
      tiers.forEach((t,k) => {
        if (roofOnly && k < tiers.length-1) { base = t.top; return }
        const {points,edges} = wind(t.rings[0],t.edges?.[0])
        if (points.length < 3) return
        const shop = k === 0 && (trades(b) || storefronts(b,s))
        const m = p.poly(points.map(([x,z]) => [x-p.x,z-p.z]),t.top,st.type,hex(st.wall),
          {base,proxies:[],yaw:st.yaw ?? 0,shop,street,familySeed:(b.id*2654435761) >>> 0})
        m.lidded = !roofs[k]
        // The island's storeys and bays (style.js), so the window rhythm is
        // the building's own.
        m.rows = Math.max(1,Math.round((t.top-(shop ? BASE+st.floor+.6 : base))/st.floor))
        m.faces.forEach((f,i) => {
          f.avenue = f.street && avenueAt(p.x+f.x,p.z+f.z,f.nx,f.nz)
          if (edges[i] & PARTY) { f.face = false; f.street = false }
          f.cols = Math.max(1,Math.round(f.width/st.pitch))
        })
        // Every avenue front keeps shops.
        if (k === 0 && !m.shop && m.faces.some(f => f.avenue)) {
          m.shop = true
          m.rows = Math.max(1,Math.round((t.top-(BASE+st.floor+.6))/st.floor))
        }
        // Only the top tier carries a roof program: the lower ones are the
        // setbacks' terraces.
        m.roof = k === tiers.length-1
        // An old front's cornice at its full depth on the top tier.
        if (m.roof && (!b.year || b.year < 1935) && CORNICE[b.family]) m.lip = CORNICE[b.family]
        masses.push(m)
        base = t.top
      })
      // The island's penthouse, a mass the roof's fittings keep clear of.
      if (penthouse && masses.length) {
        const {x,z,w,d,h,yaw} = penthouse, c = Math.cos(yaw), sn = Math.sin(yaw)
        const at = (u,v) => [x+u*c+v*sn-p.x,z-u*sn+v*c-p.z]
        const top = masses.at(-1).top
        const box = p.poly([at(-w/2,-d/2),at(w/2,-d/2),at(w/2,d/2),at(-w/2,d/2)],top+h,st.type,hex(st.wall),{base:top,proxies:[],yaw})
        box.roof = false
        box.lidded = true
        masses.push(box)
      }
      for (const m of masses) m.bare = !!roofOnly
      local.buildings.push({b,st,masses,tiers,roofOnly})
    }
    return p
  }

  // The engine's wall: one face on the island's lit-window shader, its
  // grid the engine's bays, so the ironwork and sills stand at its windows.
  function wall(f,p,local) {
    if (!local) return
    const m = f.m
    const owner = local.buildings.find(o => o.masses.includes(m))
    if (!owner || m.bare) return
    const {b,st} = owner
    const g = bays(f)
    const nx = f.nx, nz = f.nz, w = f.width/2
    const at = (u,y) => [p.x+f.x+u*nz,y,p.z+f.z-u*nx]
    const normal = [nx,0,nz]
    const key = (b.id >>> 5)%1000003+11
    const seed = ((b.id >>> 2)%999983+7057*owner.masses.indexOf(m))%2371
    const color = rgb(m.color)
    const extra = (bay,house) => ({bay,house,coat:st.coat ?? [1,1,1,0],family:[key%17,key%31]})
    const quad = (y0,y1,style,bay,house,v0 = 0,v1 = 1) =>
      walls.quad(at(w,y0),at(-w,y0),at(-w,y1),at(w,y1),normal,style,extra(bay,house),[1,v0,0,v0,0,v1,1,v1])
    if (f.face === false) {
      const lot = st.party ?? {color,kind:st.kind}
      quad(f.base,f.top,lot,[1,1,1,1],[-1,seed,f.width,f.top-f.base])
      return
    }
    const style = {color,kind:m.kind ?? st.kind}
    if (!g.rows) {
      quad(f.base,f.top,style,[1,1,1,1],[-1,seed,f.width,f.top-f.base])
      return
    }
    if (g.y0 > f.base+.05) quad(f.base,g.y0,style,[1,1,1,1],[-1,seed,f.width,g.y0-f.base])
    // The shader centres a window in its cell; the engine raises it to its
    // sill. Move the grid so the two agree.
    const height = f.top-g.y0, lift = (g.sill+g.wh/2-g.h/2)/height
    quad(g.y0,f.top,style,[g.cols,g.rows,g.ww/g.w,g.wh/g.h],[st.atlas,seed,f.width,height],-lift,1-lift)
  }

  // The programs the Manhattan quarter and the borough dress their blocks
  // with, building by building: its ironwork, then its roof.
  function decorate(p,local) {
    if (!local) return
    // The ironwork by the city's own block (about 56 m of the island's
    // block a time): as many escapes, window boxes and sills to the metre
    // of street as its streets carry.
    const groups = new Map()
    for (const o of local.buildings) {
      if (!o.masses.length || o.roofOnly) continue
      const r = o.tiers[0].rings[0]
      let cx = 0, cz = 0
      for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i+1] }
      const key = Math.floor(2*cx/r.length/ADDRESS)+','+Math.floor(2*cz/r.length/ADDRESS)
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(o)
    }
    for (const list of groups.values()) {
      // The group's escapes by its main family and its age.
      const count = new Map()
      for (const o of list) count.set(o.b.family,(count.get(o.b.family) ?? 0)+(o.b.area ?? 1))
      const family = [...count.entries()].sort((a,b) => b[1]-a[1])[0][0]
      const old = list.filter(o => !o.b.year || o.b.year < 1935).length*2 >= list.length
      const each = old ? ESCAPES[family]?.[DENSE.has(local.site.band) ? 0 : 1] ?? .5 : .12
      const from = p.draws.length
      iron(Object.create(p,{masses:{value:list.flatMap(o => o.masses)},
        seed:{value:(list[0].b.id*2246822519) >>> 0},
        lotWidth:{value:LOT[family] ?? 12},
        escapes:{value:{odds:1,each,floors:Infinity,where:s => s.f.street,rooms:s => s.f.avenue ? ROOMS.avenue : ROOMS.side}}}))
      for (let k = from; k < p.draws.length; k++) p.draws[k].iron = true
    }
    // The street floors and their painted walls, as the quarter's and the
    // borough's own programs dress them, before the ironwork.
    const quarter = QUARTER.has(local.site.band)
    const walls = random((p.seed ^ 0x6d2b79f5) >>> 0)
    if (quarter) {
      commerce(p)
      // The cafes' tables on the pavement; the quarter's kerbside fittings
      // (fixtures/curbs.js) are laid on its own street grid, and the
      // island's pavements keep their own (dress/tile.js).
      cafe(p)
      if (walls() < PICTURES.quarter) {
        const [k,n] = HUNG[Math.floor(walls()*HUNG.length)]
        quarterFresco(Object.create(p,{k:{value:k},n:{value:n}}))
      }
    } else {
      shop(p)
      const wall = walls() < PICTURES.borough ? blank(p) : null
      if (wall) boroughFresco(Object.create(p,{frescoes:{value:[{site:boroughSites[Math.floor(walls()*boroughSites.length)],f:wall}]}}))
    }
    if (wanted.has('coarse')) spill(p)
    for (const o of local.buildings) if (!o.roofOnly && o.masses.length) crest(p,o,local)
    for (const o of local.buildings) {
      if (!o.masses.length) continue
      const one = Object.create(p,{masses:{value:o.masses},seed:{value:(o.b.id*2246822519) >>> 0}})
      const top = o.masses.at(-1)
      if (!o.roofOnly && (o.box = tankRoof(o.b,o.tiers.at(-1).rings,o.st.yaw ?? 0))) timber(p,o,top,local)
      else if (QUARTER.has(local.site.band)) rooftops(one)
      else attic(one)
    }
    // The block's backs: the quarter's alleys, the borough's yards.
    if (quarter) alleys(Object.create(p,{district:{value:COURTS[local.site.band]}}))
    else yards(p)
  }

  // The light the shops throw on the pavement (the island's lit bays,
  // facade/shoplights.js): a bay for each opening of a shop's street floor.
  function spill(p) {
    for (const m of p.masses) if (m.ground && m.shop) for (const f of m.faces) {
      if (f.hidden || f.face === false || !f.street) continue
      const c = Math.cos(f.yaw), s = Math.sin(f.yaw)
      for (const [a,b] of f.openings ?? []) {
        if (b-a < 1.2) continue
        const u = (a+b)/2
        markers.push([p.x+f.x+u*c,KERB_TOP,p.z+f.z-u*s,f.yaw,b-a,...SPILL])
      }
    }
  }

  // The broadest open end wall of a block, standing over its neighbour:
  // where a painted wall goes.
  function blank(p) {
    let best = null
    for (const m of p.masses) for (const f of m.faces) {
      if (f.hidden || f.face !== false || m.bare || f.width < 9 || f.top-Math.max(f.base,BASE) < 14) continue
      if (!best || f.width*(f.top-f.base) > best.width*(best.top-best.base)) best = f
    }
    return best
  }

  // The top of an old front: its deep cornice's collision, and on some
  // street fronts the city's parapet over it, drawn once with the tile.
  function crest(p,o,local) {
    const m = o.masses.at(-1)
    if (!m.roof) return
    const rnd = random((o.b.id ^ 0x3c6ef372) >>> 0)
    const [shape,share] = PARAPET[o.b.family] ?? [null,0]
    const old = !o.b.year || o.b.year < 1935
    const color = m.cornice ?? m.color, sand = m.color
    const tone = (c,v) => ({kind:'stone',color:[(c >> 16 & 255)*v/255,(c >> 8 & 255)*v/255,(c & 255)*v/255]})
    const paint = {mould:tone(sand,1.14),rail:tone(color,.86),tile:tone(color,1.18),sand:tone(color,1),lip:tone(color,1.18),shade:tone(sand,.59)}
    const pre = new Batch()
    for (const f of m.faces) {
      if (f.hidden) continue
      const x = p.x+f.x, z = p.z+f.z
      // The cornice runs round every open face (borough/shell.js), and
      // collides round it; a roof the island lids has none drawn.
      if (m.lip >= SHELF.least && !m.lidded) {
        const out = Math.min(m.lip,SHELF.reach), mid = (out-SHELF.back)/2
        const slab = Math.min(SHELF.slab,(m.top-m.base)*.4)
        stage.solid(x+f.nx*mid,m.top-slab/2,z+f.nz*mid,f.width,slab,out+SHELF.back,{yaw:f.yaw,tag:'building'})
      }
      if (f.face === false || !f.street || !shape || !old || f.width < 6 || rnd() >= share) continue
      pre.push(x,0,z,f.yaw)
      // Laid out on a face square to its own frame (its stops are cut
      // square to the world's axes), then turned to the face.
      const c = Math.cos(f.yaw), sn = Math.sin(f.yaw)
      const stops = {solid:(u,sy,v,w,h,d,opt) => stage.solid(x+u*c+v*sn,sy,z-u*sn+v*c,w,h,d,{...opt,yaw:f.yaw})}
      pediment(stops,pre,{r:{parapet:shape,top:m.top,paint,id:''},width:f.width,nx:0,nz:1,x:0,z:0,
        shared:false,street:true,escape:!!f.landing,letter:null})
      pre.pop()
    }
    if (pre.indexCount) local.prebuilt.push({range:430,geometry:pre.geometry(true)})
    pre.drop()
  }

  // The timber tank roof (world/blocks/tanks.js), drawn once in the
  // roof's own turned frame: its silhouette with the tile, its fittings
  // close by, its boxes on the island.
  function timber(p,o,m,local) {
    const {f,u0,u1,v0,v1} = o.box
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw)
    const r = {x:(u0+u1)/2,z:(v0+v1)/2,w:u1-u0,d:v1-v0,top:m.top,seed:(o.b.id*40503) >>> 0,
      use:o.b.family === LOFT ? 'mill' : 'home',tank:true,stack:o.b.family === LOFT,low:false,id:''}
    // The barrels' round boxes, kept to set the far tanks by.
    const discs = []
    const ctx = {solid(x,y,z,w,h,d,options = {}) {
      const wx = f.x+x*c+z*s, wz = f.z-x*s+z*c
      if (options.tag === 'tank' && options.r > 0 && options.grip !== false) discs.push([wx,y-h/2,y+h/2,wz,options.r])
      stage.solid(wx,y,wz,w,h,d,{...options,yaw:(options.yaw ?? 0)+f.yaw})
    }}
    const pre = new Batch(), pending = []
    pre.push(f.x,0,f.z,f.yaw)
    pre.push(r.x,0,r.z)
    tanks(pre,r,ctx,pending,null)
    pre.pop()
    const cut = pre.indexCount
    pre.push(r.x,0,r.z)
    for (const draw of pending) draw()
    pre.pop()
    pre.pop()
    const g = pre.geometry(true)
    const part = (a,e) => {
      const q = g.clone()
      q.setIndex(Array.from(g.index.array.subarray(a,e)))
      return q
    }
    if (cut) local.prebuilt.push({range:240,geometry:part(0,cut)})
    // From afar each tower is the attics' own far tank (borough/attic/
    // tank.js at its first stage): its barrel, cone and legs a little
    // inside the timber one, which covers it close by.
    const towers = new Map()
    for (const d of discs) {
      const key = Math.round(d[0]*4)+','+Math.round(d[3]*4)
      const t = towers.get(key)
      if (!t) towers.set(key,{x:d[0],z:d[3],r:d[4],lo:d[1],eave:d[2],tip:d[2]})
      else {
        t.tip = Math.max(t.tip,d[2])
        if (d[4] > t.r) Object.assign(t,{r:d[4],lo:d[1],eave:d[2]})
      }
    }
    for (const t of towers.values()) {
      const rad = (t.r-.045)*.97, lift = t.lo-m.top
      if (!(rad > .5 && lift > 0)) continue
      local.far.push({x:t.x,z:t.z,y:m.top,j:{rad,lift,barrel:(t.eave-t.lo)*.98,roof:Math.max(.2,t.tip-t.eave)*.97,
        seed:(o.b.id*2654435761+towers.size) >>> 0,core:false,painted:false}})
    }
    if (pre.indexCount > cut) local.prebuilt.push({range:145,geometry:part(cut,pre.indexCount)})
    // Each part is its own copy.
    spent(g)
  }
}


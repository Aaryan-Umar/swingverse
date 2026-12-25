// Geometry for the island, built off the main thread: one tile in full
// (walls with the city's window shader, roofs, trim, roof furniture and
// the collision boxes), the far outlines of a region, and the land. Each
// result is a handful of geometries, so a tile is three draws however many
// buildings it holds.
import {BufferAttribute,BufferGeometry,DataUtils,Float16BufferAttribute,ShapeUtils,Vector2} from 'three'
import {area,grain,inside,offset,reverse} from './polygon.js'
import {free,resized} from '../render/free.js'
import {cover} from './cover.js'
import {PARTY,TILE} from './format.js'
import {style,random,dye} from './style.js'
import {SMALL} from './classify.js'
import {heightAt} from './scale.js'
import {suppressor,parkFilter,dressTile,PAVEMENT} from './seams.js'
import {facades,dressed,spent} from './facade/index.js'
import {covers,gaps} from './facade/neighbors.js'
import {massing,frame} from './facade/massing.js'
import {crownSite} from './facade/crowns.js'
import {lotStrips,pave} from './plazas.js'
import {medianPieces,paveMedian} from './dress/median.js'
import {cells,cellFor,CELL} from './perf/chunks.js'
import {buildWater} from './water/walk.js'
import {blockEngine,sheetLayer} from './facade/blocks.js'
import {REACH,LOW} from './facade/kit.js'
import {kerbDistance} from './dress/facades.js'

// Whether a face at x, z looking out along nx, nz fronts one of the
// tile's streets (for buildings outside the plan's traced blocks), or
// with wide, one of its avenues.
const streetsOf = (t,wide = false) => {
  const streets = (t.streets ?? []).filter(s => !wide || s.kind === 1 && s.width >= 15)
  return (x,z,nx,nz) => {
    const d = kerbDistance(streets,x+nx*3,z+nz*3)
    return d <= 7 && kerbDistance(streets,x-nx*3,z-nz*3) >= d
  }
}
import {streetPlan,roadPlan,layRoad,LIFT,LAWN_LIFT} from './road/page.js'

// The street the game's movement stands on, and the water.
export const STREET = -19.2, WATER = -22.2
const FOOT = STREET-.35

export const kinds = Object.fromEntries('plain brick stone paint iron zinc wood tar glass cloth leaf paper asphalt sand ceramic light'
  .split(' ').map((name,index) => [name,index]))

const half = typeof Float16Array === 'function' ? null : DataUtils.toHalfFloat

// Vertex attributes grow in typed arrays. extras: {name:size} of half floats.
// Growing vertex arrays that end as one BufferGeometry in the island's
// attribute layout (position, normal, color, surface, uv and extras).
export class Layer {
  constructor(extras={}) {
    this.n = 0
    this.cap = 1024
    this.extras = extras
    this.pos = new Float32Array(3*this.cap)
    this.nrm = new Int8Array(3*this.cap)
    this.col = new Uint8Array(3*this.cap)
    this.srf = new Float32Array(3*this.cap)
    this.uv = new Float32Array(2*this.cap)
    this.more = Object.fromEntries(Object.entries(extras).map(([k,size]) => [k,new Float32Array(size*this.cap)]))
    this.idx = new Uint32Array(3072)
    this.ni = 0
  }
  grow(verts,indices) {
    if (this.n+verts > this.cap) {
      const cap = Math.max(this.cap*2,this.n+verts)
      const resize = (a,size) => resized(a,size*cap)
      this.pos = resize(this.pos,3); this.nrm = resize(this.nrm,3); this.col = resize(this.col,3)
      this.srf = resize(this.srf,3); this.uv = resize(this.uv,2)
      for (const k in this.more) this.more[k] = resize(this.more[k],this.extras[k])
      this.cap = cap
    }
    if (this.ni+indices > this.idx.length) this.idx = resized(this.idx,Math.max(this.idx.length*2,this.ni+indices))
  }
  // style: {color:[r,g,b], kind, glow, ao}; extra: {name:[...]} constant for these points.
  points(list,normal,style,extra) {
    const base = this.n
    for (let k = 0; k < list.length; k += 5) {
      const i = this.n++
      this.pos[3*i] = list[k]; this.pos[3*i+1] = list[k+1]; this.pos[3*i+2] = list[k+2]
      this.uv[2*i] = list[k+3]; this.uv[2*i+1] = list[k+4]
      this.nrm[3*i] = Math.round(normal[0]*127); this.nrm[3*i+1] = Math.round(normal[1]*127); this.nrm[3*i+2] = Math.round(normal[2]*127)
      const c = style.color
      this.col[3*i] = Math.round(c[0]*255); this.col[3*i+1] = Math.round(c[1]*255); this.col[3*i+2] = Math.round(c[2]*255)
      this.srf[3*i] = kinds[style.kind] ?? style.kind ?? 0; this.srf[3*i+1] = style.glow ?? 0; this.srf[3*i+2] = style.ao ?? 1
      if (extra) for (const key in extra) this.more[key].set(extra[key],this.extras[key]*i)
    }
    return base
  }
  quad(a,b,c,d,normal,style,extra,uv=[0,0,1,0,1,1,0,1]) {
    this.grow(4,6)
    const i = this.points([...a,uv[0],uv[1],...b,uv[2],uv[3],...c,uv[4],uv[5],...d,uv[6],uv[7]],normal,style,extra)
    this.idx.set([i,i+2,i+1,i,i+3,i+2],this.ni)
    this.ni += 6
  }
  tri(i,j,k) { this.idx[this.ni++] = i; this.idx[this.ni++] = j; this.idx[this.ni++] = k }
  // last: the layer is not drawn on again. Its own arrays are then let go
  // one by one as the geometry's are made, not all held beside them until
  // the layer itself is collected.
  geometry(last = false) {
    if (!this.n) { if (last) this.drop(); return null }
    const g = new BufferGeometry(), n = this.n
    const cut = (a,length) => last ? resized(a,length) : a.slice(0,length)
    const half = (a,size) => { const h = halves(a.subarray(0,size*n),size); if (last) free(a); return h }
    g.setAttribute('position',new BufferAttribute(cut(this.pos,3*n),3))
    g.setAttribute('normal',new BufferAttribute(cut(this.nrm,3*n),3,true))
    g.setAttribute('color',new BufferAttribute(cut(this.col,3*n),3,true))
    g.setAttribute('surface',half(this.srf,3))
    g.setAttribute('uv',half(this.uv,2))
    for (const k in this.more) g.setAttribute(k,half(this.more[k],this.extras[k]))
    if (n < 65535) g.setIndex(new BufferAttribute(Uint16Array.from(this.idx.subarray(0,this.ni)),1))
    else g.setIndex(new BufferAttribute(cut(this.idx,this.ni),1))
    if (last) this.drop()
    g.computeBoundingSphere()
    return g
  }
  // Let the layer's arrays go: it is not drawn on or read again.
  drop() {
    for (const a of [this.pos,this.nrm,this.col,this.srf,this.uv,this.idx,...Object.values(this.more)]) free(a)
    this.pos = this.nrm = this.col = this.srf = this.uv = this.idx = null
    this.more = {}
  }
}

// Give a plain three.js geometry the island's colour and surface
// attributes, for the shared materials: color [r,g,b] in 0..1 (linear),
// kind a surface name (plain brick stone paint iron zinc wood tar glass cloth
// leaf paper asphalt sand ceramic light), glow 0..1.
export function paint(geometry,color,kind='plain',glow=0,ao=1) {
  const n = geometry.attributes.position.count
  const c = new Uint8Array(3*n), surface = new Float32Array(3*n)
  for (let i = 0; i < n; i++) {
    c[3*i] = Math.round(color[0]*255); c[3*i+1] = Math.round(color[1]*255); c[3*i+2] = Math.round(color[2]*255)
    surface[3*i] = kinds[kind] ?? 0; surface[3*i+1] = glow; surface[3*i+2] = ao
  }
  geometry.setAttribute('color',new BufferAttribute(c,3,true))
  geometry.setAttribute('surface',new BufferAttribute(surface,3))
  if (!geometry.attributes.uv) geometry.setAttribute('uv',new BufferAttribute(new Float32Array(2*n),2))
  return geometry
}

function halves(values,size) {
  const a = new Float16BufferAttribute(values.length,size)
  if (half) for (let i = 0; i < values.length; i++) a.array[i] = half(values[i])
  else new Float16Array(a.array.buffer).set(values)
  return a
}

// Triangles of a flat polygon with holes, as indices into its points.
function triangulate(rings) {
  const contour = [], holes = []
  rings.forEach((ring,k) => {
    const list = []
    for (let i = 0; i < ring.length; i += 2) list.push(new Vector2(ring[i],ring[i+1]))
    if (k) holes.push(list)
    else contour.push(...list)
  })
  return ShapeUtils.triangulateShape(contour,holes)
}

// A flat face at height y over the rings (outline first), facing up.
export function lid(layer,rings,y,style) {
  const points = rings.flatMap(r => Array.from(r))
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < points.length; i += 2) {
    x0 = Math.min(x0,points[i]); x1 = Math.max(x1,points[i]); z0 = Math.min(z0,points[i+1]); z1 = Math.max(z1,points[i+1])
  }
  const faces = triangulate(rings)
  // A ring the triangulator cannot cover whole (a self-touching or
  // degenerate outline in the data) must not leave the building a
  // hollow shell with only its parapet ring showing: fan the outline
  // from its middle a hair below, under whatever triangles there are.
  const want = Math.abs(area(rings[0]))-rings.slice(1).reduce((s,r) => s+Math.abs(area(r)),0)
  let got = 0
  for (const [a,b,c] of faces)
    got += Math.abs((points[2*b]-points[2*a])*(points[2*c+1]-points[2*a+1])-
      (points[2*b+1]-points[2*a+1])*(points[2*c]-points[2*a]))/2
  const outline = rings[0], n = outline.length/2
  let cx = 0, cz = 0
  for (let i = 0; i < outline.length; i += 2) { cx += outline[i]; cz += outline[i+1] }
  cx /= n; cz /= n
  // The middle itself open (a self-crossing outline whose signed area
  // the triangles can still match) is the hollow case that shows.
  const middleCovered = faces.some(([a,b,c]) => {
    const d = (points[2*b+1]-points[2*c+1])*(points[2*a]-points[2*c])+
      (points[2*c]-points[2*b])*(points[2*a+1]-points[2*c+1])
    if (!d) return false
    const l1 = ((points[2*b+1]-points[2*c+1])*(cx-points[2*c])+
      (points[2*c]-points[2*b])*(cz-points[2*c+1]))/d
    const l2 = ((points[2*c+1]-points[2*a+1])*(cx-points[2*c])+
      (points[2*a]-points[2*c])*(cz-points[2*c+1]))/d
    return l1 >= -.01 && l2 >= -.01 && 1-l1-l2 >= -.01
  })
  const fan = want > 1 && (got < want*.9 || inside(rings,cx,cz) && !middleCovered)
  if (!faces.length && !fan) return null
  layer.grow(points.length/2+(fan ? n+1 : 0),faces.length*3+(fan ? n*3 : 0))
  const list = []
  for (let i = 0; i < points.length; i += 2)
    list.push(points[i],y,points[i+1],(points[i]-x0)/Math.max(1,x1-x0),(points[i+1]-z0)/Math.max(1,z1-z0))
  const base = layer.points(list,[0,1,0],style)
  for (const [a,b,c] of faces) {
    // Facing up: counter-clockwise from above in x,z means a negative cross.
    const ax = points[2*a], az = points[2*a+1]
    const cross = (points[2*b]-ax)*(points[2*c+1]-az)-(points[2*b+1]-az)*(points[2*c]-ax)
    if (cross < 0) layer.tri(base+a,base+b,base+c)
    else layer.tri(base+a,base+c,base+b)
  }
  if (fan) {
    const under = []
    for (let i = 0; i < outline.length; i += 2) under.push(outline[i],y-.04,outline[i+1],.5,.5)
    under.push(cx,y-.04,cz,.5,.5)
    const b0 = layer.points(under,[0,1,0],style)
    for (let k = 0; k < n; k++) {
      const a = k, b = (k+1)%n
      const cross = (outline[2*b]-outline[2*a])*(cz-outline[2*a+1])-(outline[2*b+1]-outline[2*a+1])*(cx-outline[2*a])
      if (cross < 0) layer.tri(b0+a,b0+b,b0+n)
      else layer.tri(b0+a,b0+n,b0+b)
    }
  }
  return {points,faces}
}

// One wall per edge, base to top, with the window grid for the shader.
export function walls(layer,ring,edges,y0,y1,st,windows=true) {
  const n = ring.length/2
  for (let k = 0; k < n; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < .05) continue
    const nx = (bz-az)/len, nz = -(bx-ax)/len
    const party = edges && edges[k] & PARTY
    const cols = Math.max(1,Math.round(len/st.pitch)), rows = Math.max(1,Math.round((y1-y0)/st.floor))
    const blank = !windows || party || len < st.pitch*.55 || st.atlas < 0
    const extra = layer.more.bay ? {bay:[cols,rows,st.xFill,st.yFill],house:[blank ? -1 : st.atlas,st.seed,len,y1-y0],
      ...layer.more.coat ? {coat:st.coat,family:st.key} : {},...layer.more.cell ? {cell:[st.cell]} : {}} : null
    // Seen from outside, the edge runs right to left: u falls along it.
    const lot = party && st.party
    layer.quad([ax,y0,az],[bx,y0,bz],[bx,y1,bz],[ax,y1,az],[nx,0,nz],lot ? st.party : {color:st.wall,kind:st.kind},extra,[1,0,0,0,0,1,1,1])
  }
}

// A band standing out from the wall at the roof line, the parapet above it.
function crown(layer,ring,edges,top,st) {
  const n = ring.length/2
  const out = offset(ring,.55,2), mid = offset(ring,.3,2)
  const trim = {color:st.trim,kind:'stone'}, shade = {color:st.trim.map(c => c*.62),kind:'stone',ao:.8}
  for (let k = 0; k < n; k++) {
    if (edges && edges[k] & PARTY) continue
    const q = (k+1)%n
    const a = [ring[2*k],ring[2*k+1]], b = [ring[2*q],ring[2*q+1]]
    const A = [out[2*k],out[2*k+1]], B = [out[2*q],out[2*q+1]]
    const M = [mid[2*k],mid[2*k+1]], N = [mid[2*q],mid[2*q+1]]
    const len = Math.hypot(b[0]-a[0],b[1]-a[1])
    if (len < .3) continue
    const nx = (b[1]-a[1])/len, nz = -(b[0]-a[0])/len
    const lo = top-.75, hi = top+.15
    // Underside, face, top; then a lower string course.
    layer.quad([a[0],lo,a[1]],[b[0],lo,b[1]],[B[0],lo,B[1]],[A[0],lo,A[1]],[0,-1,0],shade)
    layer.quad([A[0],lo,A[1]],[B[0],lo,B[1]],[B[0],hi,B[1]],[A[0],hi,A[1]],[nx,0,nz],trim)
    layer.quad([a[0],hi,a[1]],[A[0],hi,A[1]],[B[0],hi,B[1]],[b[0],hi,b[1]],[0,1,0],trim)
    layer.quad([M[0],lo-1.4,M[1]],[N[0],lo-1.4,N[1]],[N[0],lo-1.15,N[1]],[M[0],lo-1.15,M[1]],[nx,0,nz],trim)
  }
}

function parapet(layer,ring,edges,top,height,st) {
  const n = ring.length/2
  for (let k = 0; k < n; k++) {
    if (edges && edges[k] & PARTY) continue
    const q = (k+1)%n
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*q], bz = ring[2*q+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < .3) continue
    const nx = (bz-az)/len, nz = -(bx-ax)/len
    layer.quad([ax,top,az],[bx,top,bz],[bx,top+height,bz],[ax,top+height,az],[nx,0,nz],{color:st.wall,kind:st.kind,ao:.92})
  }
}

// A box with its sides along the turned frame (yaw as the collision shapes).
function box(layer,x,y,z,w,h,d,yaw,style) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const at = (u,v) => [x+u*c+v*s,z-u*s+v*c]
  const corners = [at(-w/2,-d/2),at(w/2,-d/2),at(w/2,d/2),at(-w/2,d/2)]
  const ring = corners.flat()
  // Counter-clockwise in x,z for outward walls.
  const r = area(ring) > 0 ? ring : reverse(ring)
  const n = 4
  for (let k = 0; k < n; k++) {
    const ax = r[2*k], az = r[2*k+1], bx = r[2*((k+1)%n)], bz = r[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az) || 1
    layer.quad([ax,y,az],[bx,y,bz],[bx,y+h,bz],[ax,y+h,az],[(bz-az)/len,0,-(bx-ax)/len],style)
  }
  lid(layer,[r],y+h,style)
}

// A facade's solid that a climber reaches round (a deep cornice) turned
// square to the building's collision box its back stands in: a footprint's
// boxes can run a degree or two off the drawn face, and the climb reaches
// only round a solid square to the wall it climbs. Turned about its middle
// only while its ends move less than TURN; else it keeps its own yaw.
const TURN = .25
function square(c,shapes,own) {
  const [x,y,z,w,h,d,yaw] = c
  let best = yaw, least = Infinity
  for (let k = 0; k < own; k++) {
    const s = shapes[k]
    if (s.tag !== 'building' || s.r || y-h/2 < s.y-s.h/2 || y-h/2 > s.y+s.h/2) continue
    const q = Math.PI/2, turn = ((s.yaw-yaw)%q+q+q/2)%q-q/2
    if (Math.abs(turn) >= least || Math.abs(turn)*w/2 > TURN) continue
    // Its back: one end of its depth, a little in, inside the box.
    let inside = false
    for (const e of [1,-1]) {
      const bx = x-e*Math.sin(yaw)*(d/2-.15), bz = z-e*Math.cos(yaw)*(d/2-.15)
      const u = (bx-s.x)*Math.cos(s.yaw)-(bz-s.z)*Math.sin(s.yaw), v = (bx-s.x)*Math.sin(s.yaw)+(bz-s.z)*Math.cos(s.yaw)
      if (Math.abs(u) < s.w/2 && Math.abs(v) < s.d/2) inside = true
    }
    if (inside) { least = Math.abs(turn); best = yaw+turn }
  }
  return best
}

// Collision boxes for the rings from y0 to y1, as the stage's solid(): cut
// from the same rings the walls are drawn on (see cover.js).
function solids(out,rings,y0,y1) {
  for (const b of cover(rings,-grain(rings[0])))
    out.push({x:b.x,y:(y0+y1)/2,z:b.z,w:b.w,h:y1-y0,d:b.d,yaw:b.yaw,tag:'building'})
}

// A tile's massing alone, positions only: the tiers' walls and roofs and
// the boxes standing on them. It is never drawn; it casts the wide shadow
// map in place of the tile's thousands of facade pieces, which are
// smaller than a texel of that map.
export class Shell {
  constructor() {
    this.p = []
    this.i = []
  }
  walls(ring,y0,y1) {
    const n = ring.length/2, p = this.p
    for (let k = 0; k < n; k++) {
      const q = (k+1)%n, base = p.length/3
      if (Math.hypot(ring[2*q]-ring[2*k],ring[2*q+1]-ring[2*k+1]) < .05) continue
      p.push(ring[2*k],y0,ring[2*k+1],ring[2*q],y0,ring[2*q+1],ring[2*q],y1,ring[2*q+1],ring[2*k],y1,ring[2*k+1])
      this.i.push(base,base+1,base+2,base,base+2,base+3)
    }
  }
  // A roof: the points and triangles its lid was drawn with.
  lid(drawn,y) {
    if (!drawn) return
    const base = this.p.length/3
    for (let k = 0; k < drawn.points.length; k += 2) this.p.push(drawn.points[k],y,drawn.points[k+1])
    for (const [a,b,c] of drawn.faces) this.i.push(base+a,base+b,base+c)
  }
  box(x,y,z,w,h,d,yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw), base = this.p.length/3
    for (const [u,v,t] of [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],[-1,1,-1],[1,1,-1],[1,1,1],[-1,1,1]])
      this.p.push(x+u*w/2*c+t*d/2*s,y+v*h/2,z-u*w/2*s+t*d/2*c)
    for (const [a,b,cc,dd] of [[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7]])
      this.i.push(base+a,base+b,base+cc,base+a,base+cc,base+dd)
  }
  geometry() {
    if (!this.i.length) return null
    const g = new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(Float32Array.from(this.p),3))
    g.setIndex(new BufferAttribute(this.p.length/3 > 65535 ? Uint32Array.from(this.i) : Uint16Array.from(this.i),1))
    g.computeBoundingSphere()
    return g
  }
}

// One building into the layers; its collision shapes into shapes.
function building(L,shapes,b,band,city,engine) {
  const st = style(b,band)
  const rnd = st.rnd
  const rings = b.rings, edges = b.edges
  // Tiers: the footprint to the street wall, then narrower rectangles.
  const tiers = massing(b,st).map(t => ({rings:t.rings,edges:t.edges,top:STREET+t.height}))
  // Most buildings are drawn by the city's own facade generators; sheds
  // and kiosks stay plain blocks.
  const f0 = frame(rings[0])
  const fancy = city && dressed(b,b.family) && (b.family !== SMALL || st.windows)
  let drawn = null, roofs = null
  if (fancy) {
    st.yaw = f0.yaw
    st.fill = tiers.length > 1 ? 1 : f0.fill
    // The walk-ups, lofts and prewar blocks: the city's block engine draws
    // them whole, street floors to roof fittings (facade/blocks.js).
    if (engine?.takes(b,st)) roofs = engine.add(b,st,band,tiers)
    else drawn = city.draw(b,st,band,tiers,STREET)
  }
  // The roof of a building the facade kit draws whole is the block
  // engine's to dress, but a crown's (it takes the whole roof).
  const dresses = fancy && !roofs && engine && !drawn.crowned && b.family !== SMALL && !crownSite(b,st)
  let y0 = FOOT
  for (const [k,t] of tiers.entries()) {
    if (fancy) {
      // Light courts keep plain walls.
      for (let r = 1; r < t.rings.length; r++) walls(L.walls,t.rings[r],t.edges?.[r],y0,t.top,st)
      if (L.shade) for (const ring of t.rings) L.shade.walls(ring,y0,t.top)
      // Each tier collides from where its walls start: a setback cut from
      // the lot's box can overhang a notch in the lot below it.
      solids(shapes,t.rings,k ? y0 : WATER,t.top)
      y0 = t.top
      // A roof the engine fans out still gets the island's lid a hair
      // below the fan: if the engine's roof section is ever dropped
      // (facade/blocks.js finish, where sections and masses must line
      // up), the building keeps a roof instead of a hollow parapet ring.
      const top = lid(L.decks,t.rings,roofs?.[k] ? t.top-.03 : t.top,{color:st.roof,kind:st.roofKind})
      L.shade?.lid(top,t.top)
      continue
    }
    const last = k === tiers.length-1
    for (const [r,ring] of t.rings.entries()) walls(L.walls,ring,t.edges?.[r],y0,t.top,st,st.windows)
    if (L.shade) for (const ring of t.rings) L.shade.walls(ring,y0,t.top)
    L.shade?.lid(lid(L.decks,t.rings,t.top,{color:st.roof,kind:st.roofKind}),t.top)
    if (st.cornice && (last || k === 0)) crown(L.solid,t.rings[0],t.edges?.[0],t.top,st)
    if (st.parapet && last) parapet(L.solid,t.rings[0],t.edges?.[0],t.top,.95,st)
    solids(shapes,t.rings,k ? y0 : WATER,t.top)
    y0 = t.top
  }
  const roof = tiers.at(-1)
  const lift = roof.top
  // A penthouse; what else stands on the roof is the block engine's.
  // A crown takes the whole roof.
  let penthouse = null
  if (st.penthouse && !drawn?.crowned && !roofs) {
    const f = frame(roof.rings[0])
    const w = (f.u1-f.u0)*.5, d = (f.v1-f.v0)*.5
    if (w > 5 && d > 5 && f.fill > .6) {
      const h = 4+rnd()*4, [x,z] = f.toWorld((f.u0+f.u1)/2,(f.v0+f.v1)/2)
      box(L.solid,x,lift,z,w,h,d,f.yaw,{color:st.trim.map(c => c*.7),kind:'zinc'})
      L.shade?.box(x,lift+h/2,z,w,h,d,f.yaw)
      shapes.push({x,y:lift+h/2,z,w,h,d,yaw:f.yaw,tag:'building'})
      penthouse = {x,z,w,d,h,yaw:f.yaw}
    }
  }
  if (dresses) engine.addRoof(b,st,band,tiers,penthouse)
  // A pavement around the footprint. The offset is a full pavement
  // wide whatever the fronts' distance to the kerb, so at a narrow
  // street or an acute corner the band runs out over the carriageway:
  // it lies under the road sheet (road/page.js LIFT), above the lawns,
  // and the trimmed pavement slabs stand on it at the kerb height.
  if (b.family !== SMALL || b.height > 3) {
    const kerb = offset(rings[0],PAVEMENT,1.6)
    if (area(kerb) > 0) lid(L.solid,[kerb],STREET+LIFT-.008,{color:[.52,.48,.53],kind:'stone',ao:.95})
  }
}

// The band of the island a point is in, from the index's band edges.
export function bandAt(bands,x) {
  let k = 0
  for (let i = 1; i < bands.length; i++) if (x >= bands[i].from) k = i
  return k
}

// parks: rings of the parks touching the tile, for the dressers.
// detail: 'all' builds every layer. A streamed tile is built in parts:
// 'base' is what is seen from afar (the massing and the facades' coarse
// tier, the shopfront and poster batches, the dressing, the collision
// shapes); 'mid' is only the facades' mid tier (ornament seen to 300 m,
// or 200 m on the light tier) and 'fine' only the finest (window
// hardware, sills and hoods, shop interiors: within 160 m), each as
// layers to add to a tile already shown. The light tier builds 'base'
// unless asked.
// squares: whether the close layers are sorted by ground square (perf/chunks.js).
// water: the tile's share of the waterfront (water/walk.js waterfront near).
// plan: the island's street plan (plan.js; road/page.js byTile as plan.byTile), for the roadway.
export function buildTile(t,bands,{parks = [],low = false,plain = false,detail = low ? 'base' : 'all',squares = true,plan = null,water = null} = {}) {
  const engineLayers = []
  // Only the layers to add to a tile that stands already.
  const added = detail === 'mid' || detail === 'fine'
  const L = {walls:new Layer({bay:4,house:4,coat:4,family:2}),decks:new Layer(),solid:new Layer(),shade:added ? null : new Shell()}
  const shapes = []
  const tiers = detail === 'base' ? ['coarse','wide'] : detail === 'mid' ? ['mid'] : detail === 'fine' ? ['near','close'] : undefined
  const city = plain ? null : facades({low,walls:L.walls,tiers})
  const engine = city ? blockEngine({walls:L.walls,direct:name => city.kit.direct(name),tiers:tiers ?? ['coarse','wide','mid','near','close'],
    reach:low ? LOW : REACH,low,plan:plan && {blocks:plan.blocks,index:plan.index},streetAt:streetsOf(t),avenueAt:streetsOf(t,true)}) : null
  const cx = (t.i+.5)*TILE, band = bandAt(bands,cx)
  const skip = suppressor()
  const at = b => heightAt(t.height[b]/10,t.rings[b][0][0],t.rings[b][0][1],t.id[b])
  const cover = city ? covers(t,at) : []
  const gap = city ? gaps(t) : []
  for (let b = 0; b < t.count; b++) {
    if (skip?.(t.bin[b],t.rings[b][0])) continue
    const record = {covers:cover[b],gaps:gap[b],id:t.id[b],height:at(b),real:t.height[b]/10,floors:t.floors[b],year:t.year[b],family:t.family[b],landuse:t.landuse?.[b] ?? 0,
      cls:t.cls[b],area:Math.abs(area(t.rings[b][0])),rings:t.rings[b],edges:t.edges[b],flags:t.flags[b]}
    building(L,shapes,record,band,city,engine)
  }
  // The engine's blocks, drawn once all the tile's buildings are in.
  const made = engine ? engine.finish({decks:L.decks,solid:L.solid,layers:engineLayers}) : {solids:[],lights:[],contacts:[],markers:[]}
  const extra = city ? city.finish(L.solid) : {layers:[],solids:[]}
  extra.layers.push(...engineLayers)
  extra.solids.push(...made.solids)
  // The tile's layers are put in order of ground squares, so the page can
  // draw the squares in view and within reach and leave the rest.
  if (squares) for (const l of extra.layers) {
    const n = l.geometry.index.count/3, c = cells(l.geometry,CELL)
    if (c) { l.cells = c; l.judge = cellFor(l.reach ?? Infinity,n) }
  }
  if (added) {
    // Only the richer layers; what they stand on is already there.
    const layers = extra.layers.filter(l => l.name === 'fine' || l.name === 'iron' || sheetLayer(l.name))
    for (const l of extra.layers) if (!layers.includes(l)) spent(l.geometry)
    for (const l of [L.walls,L.decks,L.solid]) l.drop()
    return {layers,vertices:layers.reduce((n,l) => n+l.geometry.attributes.position.count,0)}
  }
  const own = shapes.length
  for (const c of extra.solids) {
    shapes.push({x:c[0],y:c[1],z:c[2],w:c[3],h:c[4],d:c[5],yaw:c[8] ? square(c,shapes,own) : c[6],r:c[7]})
    // What the facades stand on the roofs (crowns, bulkheads), as boxes.
    if (!c[7] && !c[9]) L.shade.box(c[0],c[1],c[2],c[3],c[4],c[5],c[6] || 0)
  }
  // A tile whose dressing fails still shows its buildings, and they still
  // collide: a tile that fails whole never shows, and its buildings stay
  // drawn from afar with nothing to stop the player.
  // The waterfront: the city's river walk and piers on the tile's shore
  // (water/walk.js), with colliders from what they draw; the dressing
  // plants the walk's trees.
  let quay = null
  if (water) {
    try { quay = buildWater(t,water,{low,parks}); t.quayTrees = quay.trees; t.quayPaths = quay.paths }
    catch (error) { console.error(`Tile ${t.i},${t.j}: its waterfront failed and is left out`,error) }
  }
  let dress = null, colliders = []
  try { ({dress,colliders} = dressTile(t,{bands,band,parks,low,plan})) }
  catch (error) { console.error(`Tile ${t.i},${t.j}: its dressing failed and is left out`,error) }
  if (quay) colliders = colliders.concat(quay.colliders)
  // The open ground beside streets that keep their width (the dressing
  // has measured their kerbs and lots): paved, the roadway stopping at
  // the kerb.
  pave(L.solid,lotStrips(t,plan),STREET)
  // The roadway: the city's road sheet, laid from the island's street plan.
  const road = new Layer({lane:4}), bounds = [t.i*TILE,t.j*TILE,(t.i+1)*TILE,(t.j+1)*TILE]
  try { if (plan) layRoad(road,roadPlan(streetPlan(plan,bounds),bounds),STREET) }
  catch (error) { console.error(`Tile ${t.i},${t.j}: its roadway failed and is left out`,error) }
  // The kerbed island down the avenue's median under the rail viaduct,
  // where its sheds are left out (dress/median.js).
  paveMedian(L.solid,medianPieces(t),STREET)
  // Collision shapes as a flat array: x,y,z,w,h,d,yaw,r.
  const solid = new Float32Array(8*(shapes.length+colliders.length))
  shapes.forEach((s,k) => solid.set([s.x,s.y,s.z,s.w,s.h,s.d,s.yaw,s.r || 0],8*k))
  colliders.forEach((c,k) => solid.set([c[0],c[1],c[2],c[3],c[4],c[5],c[6] || 0,c[7] || 0],8*(shapes.length+k)))
  // Who made each shape, for checks and the collision overlay: 1 the
  // buildings, 2 the facades, 3 the street and roof dressing.
  const owners = new Uint8Array(shapes.length+colliders.length).fill(3)
  owners.fill(1,0,own).fill(2,own,shapes.length)
  // The lit shopfront bays, 8 numbers each (facade/shoplights.js).
  const shops = new Float32Array([...extra.markers ?? [],...made.markers ?? []].flat())
  // The lights the facade generators and the block engine set (7 numbers
  // each: kind 0 a light, 1 a glow; x, y, z, radius, colour, intensity).
  const glows = new Float32Array([...extra.lights ?? [],...made.lights])
  // The block engine's resting shade (7 numbers a spot: x, y, z, w, d,
  // alpha, yaw), with the base.
  const contacts = new Float32Array(made.contacts)
  const quays = quay ? {walk:quay.walk,rails:quay.rails,print:quay.print,fixtures:quay.fixtures,detail:quay.detail} : null
  // Where the river walk's people may stroll [x0, z0, x1, z1] and sit [x, z,
  // yaw], for whatever peoples the streets (water/walk.js).
  const strolls = quay ? {paths:new Float32Array(quay.paths.flat()),seats:new Float32Array(quay.seats.flat())} : null
  // The walk's lanterns [x, y, z, colour], lit as the city lights its own.
  const lanterns = quay ? new Float32Array(quay.lanterns) : null
  const trim = L.solid.geometry(true), trimCells = squares && trim ? cells(trim,CELL) : null
  return {strolls,quays,lanterns,walls:L.walls.geometry(true),decks:L.decks.geometry(true),solid:trim,trimCells,shade:L.shade.geometry(),road:road.geometry(true),shapes:solid,owners,dress,shops,glows,contacts,layers:extra.layers,
    vertices:L.walls.n+L.decks.n+L.solid.n+road.n+extra.layers.reduce((n,l) => n+l.geometry.attributes.position.count,0)}
}

// Far outlines of the buildings whose tiles fall in [i0,i1) x [j0,j1).
export function buildFar(far,grid,bands,[i0,i1,j0,j1]) {
  const L = {walls:new Layer({bay:4,house:4,cell:1}),decks:new Layer({cell:1})}
  const skip = suppressor()
  for (let b = 0; b < far.count; b++) {
    const cell = far.tile[b], i = grid.i0+cell%grid.cols, j = grid.j0+Math.floor(cell/grid.cols)
    if (i < i0 || i >= i1 || j < j0 || j >= j1) continue
    const ring = far.ring(b)
    if (skip?.(far.bin[b],ring)) continue
    const height = heightAt(far.height[b]/10,ring[0],ring[1],far.id[b])
    const st = style({id:far.id[b],height,real:far.height[b]/10,floors:far.floors[b],year:0,family:far.family[b],cls:'',area:Math.abs(area(ring))},
      bandAt(bands,(i+.5)*TILE))
    st.cell = cell
    const top = STREET+height
    walls(L.walls,ring,null,FOOT,top,st,height > 7)
    const before = L.decks.n
    lid(L.decks,[ring],top,{color:st.roof,kind:st.roofKind})
    L.decks.more.cell.fill(cell,before,L.decks.n)
  }
  return {walls:L.walls.geometry(true),decks:L.decks.geometry(true)}
}

// The land at street level with its quay down to the water, and the parks.
export function buildBase(shapes) {
  const ground = new Layer(), parks = new Layer()
  const land = shapes.find(s => s.kind === 0)
  // Under the roadway's sheet (road/page.js) and wherever it is not: the
  // city's own tar, as its courtyards are (world/street/paving.js).
  lid(ground,land.rings,STREET,{color:[.29,.282,.322],kind:'asphalt'})
  for (const ring of land.rings) {
    const n = ring.length/2
    for (let k = 0; k < n; k++) {
      const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
      const len = Math.hypot(bx-ax,bz-az)
      if (len < .05) continue
      ground.quad([ax,WATER-3,az],[bx,WATER-3,bz],[bx,STREET,bz],[ax,STREET,az],[(bz-az)/len,0,-(bx-ax)/len],
        {color:[.42,.37,.4],kind:'stone'})
    }
  }
  const rnd = random(7), replaced = parkFilter()
  for (const s of shapes) if (s.kind === 1 && !replaced?.(s.rings)) {
    const g = .85+.3*rnd()
    // Under the road sheet, as the named parks' lawns are (LAWN_LIFT).
    lid(parks,s.rings,STREET+LAWN_LIFT,{color:[.17*g,.3*g,.08*g],kind:'leaf'})
  }
  return {ground:ground.geometry(true),parks:parks.geometry(true)}
}

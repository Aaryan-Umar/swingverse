// Shared pieces for the island's landmarks: a vertex layer in the island's
// own layout (so a landmark draws with the island's materials: the walls
// with their lit rooms, the painted trim), rings, prisms, drums, spikes and
// boxes, and the collision shapes the motion geometry reads. Pure: nothing
// here touches a scene.
import {BufferAttribute,BufferGeometry,DataUtils,Float16BufferAttribute,ShapeUtils,Vector2} from 'three'
import {area,reverse,rectangles,grain} from '../polygon.js'
import {cover} from '../cover.js'
import {heightAt,storeys} from '../scale.js'

// The island's street and river levels, as the tile builder has them (kept
// here so the landmark modules, which the tile workers load, never import
// the builder back).
export const STREET = -19.2, WATER = -22.2
// A height in metres above the street, as the island builds it at x, z
// (where the building stands: heights grow downtown).
export const above = (h,x,z) => STREET+heightAt(h,x,z)
// A building's parts: real heights inside a building whose real top is top,
// standing at x, z, as the island builds them. Use above() only for a whole
// building's top.
export const inside = (top,x,z) => { const s = storeys(top,x,z); return h => STREET+s(h) }
export {heightAt,storeys}

const kinds = Object.fromEntries('plain brick stone paint iron zinc wood tar glass cloth leaf paper asphalt sand ceramic light'
  .split(' ').map((name,index) => [name,index]))

const half = typeof Float16Array === 'function' ? null : DataUtils.toHalfFloat
function halves(values,size) {
  const a = new Float16BufferAttribute(values.length,size)
  if (half) for (let i = 0; i < values.length; i++) a.array[i] = half(values[i])
  else new Float16Array(a.array.buffer).set(values)
  return a
}

// A colour from 0xrrggbb, scaled.
export const hex = (color,gain=1) => [
  Math.min(1,(color >> 16)*gain/255),Math.min(1,((color >> 8) & 255)*gain/255),Math.min(1,(color & 255)*gain/255)]

// A paint: colour, surface kind, glow (negative: only after dark, as the
// city's shader reads it) and ambient occlusion.
export const paint = (color,kind='stone',glow=0,ao=1) => ({color:Array.isArray(color) ? color : hex(color),kind,glow,ao})

// The facade shader's window types (atlas rows), as the island's styles.
export const WINDOWS = {home:0,mill:1,deco:2,glass:3,office:4,suite:5}

// Vertices grow in plain arrays: a landmark is a few thousand triangles.
export class Layer {
  constructor(windows=false) {
    this.windows = windows
    this.pos = []; this.nrm = []; this.col = []; this.srf = []; this.uv = []; this.idx = []
    if (windows) { this.bay = []; this.house = []; this.coat = []; this.family = [] }
  }
  get count() { return this.pos.length/3 }
  get triangles() { return this.idx.length/3 }
  // One point: position, normal, uv, paint, glow override, window record.
  point(p,n,uv,st,glow,face) {
    this.pos.push(p[0],p[1],p[2])
    const l = Math.hypot(n[0],n[1],n[2]) || 1
    this.nrm.push(Math.round(n[0]/l*127),Math.round(n[1]/l*127),Math.round(n[2]/l*127))
    const c = st.color
    this.col.push(Math.round(c[0]*255),Math.round(c[1]*255),Math.round(c[2]*255))
    this.srf.push(kinds[st.kind] ?? st.kind ?? 0,glow ?? st.glow ?? 0,st.ao ?? 1)
    this.uv.push(uv[0],uv[1])
    if (this.windows) {
      const f = face || BLANK
      this.bay.push(...f.bay); this.house.push(...f.house); this.coat.push(...f.coat); this.family.push(...f.family)
    }
    return this.count-1
  }
  // A quad a,b,c,d (counter-clockwise seen from its front), optional glow
  // per corner and a window record.
  quad(a,b,c,d,n,st,{glow,face,uv=[1,0,0,0,0,1,1,1]} = {}) {
    const g = glow || [undefined,undefined,undefined,undefined]
    const i = this.point(a,n,[uv[0],uv[1]],st,g[0],face)
    this.point(b,n,[uv[2],uv[3]],st,g[1],face)
    this.point(c,n,[uv[4],uv[5]],st,g[2],face)
    this.point(d,n,[uv[6],uv[7]],st,g[3],face)
    // Front faces wind counter-clockwise seen along -n, whichever way
    // the corners were listed.
    if (facing(a,c,b,n)) this.idx.push(i,i+2,i+1,i,i+3,i+2)
    else this.idx.push(i,i+1,i+2,i,i+2,i+3)
  }
  tri(a,b,c,n,st,glow) {
    const g = glow || []
    const i = this.point(a,n,[0,0],st,g[0])
    this.point(b,n,[1,0],st,g[1])
    this.point(c,n,[.5,1],st,g[2])
    if (facing(a,b,c,n)) this.idx.push(i,i+1,i+2)
    else this.idx.push(i,i+2,i+1)
  }
  // Every point of another layer, moved.
  merge(other) {
    const base = this.count
    for (const k of ['pos','nrm','col','srf','uv']) for (const v of other[k]) this[k].push(v)
    if (this.windows) for (const k of ['bay','house','coat','family']) {
      if (other.windows) for (const v of other[k]) this[k].push(v)
      else for (let i = 0; i < other.count; i++) this[k].push(...BLANK[k])
    }
    for (const i of other.idx) this.idx.push(base+i)
  }
  geometry() {
    if (!this.count) return null
    const g = new BufferGeometry(), n = this.count
    g.setAttribute('position',new BufferAttribute(new Float32Array(this.pos),3))
    g.setAttribute('normal',new BufferAttribute(new Int8Array(this.nrm),3,true))
    g.setAttribute('color',new BufferAttribute(new Uint8Array(this.col),3,true))
    g.setAttribute('surface',halves(this.srf,3))
    g.setAttribute('uv',halves(this.uv,2))
    if (this.windows) {
      g.setAttribute('bay',halves(this.bay,4))
      g.setAttribute('house',halves(this.house,4))
      g.setAttribute('coat',halves(this.coat,4))
      g.setAttribute('family',halves(this.family,2))
    }
    g.setIndex(new BufferAttribute(n < 65535 ? new Uint16Array(this.idx) : new Uint32Array(this.idx),1))
    g.computeBoundingSphere()
    g.computeBoundingBox()
    return g
  }
}

function facing(a,b,c,n) {
  const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2], vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2]
  return (uy*vz-uz*vy)*n[0]+(uz*vx-ux*vz)*n[1]+(ux*vy-uy*vx)*n[2] >= 0
}

const BLANK = {bay:[1,1,.5,.5],house:[-1,0,1,1],coat:[1,1,1,0],family:[0,0]}

// A window type for a wall: the island's facade shader draws the rooms.
// type: a WINDOWS name; pitch and floor in metres; coat: curtain-wall tint.
export function facade(type,{pitch,floor,xFill,yFill,seed=1,coat=[1,1,1,0],family=[3,11]} = {}) {
  const defaults = {home:[2.87,3.21,.49,.614],mill:[4.38,4.02,.71,.615],deco:[2.83,3.65,.57,.673],
    glass:[2.33,3.94,.954,.853],office:[4.36,3.89,.91,.588],suite:[3.62,3.38,.672,.663]}[type]
  return {atlas:WINDOWS[type],pitch:pitch ?? defaults[0],floor:floor ?? defaults[1],
    xFill:xFill ?? defaults[2],yFill:yFill ?? defaults[3],seed,coat,family}
}
function record(f,len,h) {
  if (!f) return BLANK
  return {bay:[Math.max(1,Math.round(len/f.pitch)),Math.max(1,Math.round(h/f.floor)),f.xFill,f.yFill],
    house:[len < f.pitch*.55 ? -1 : f.atlas,f.seed,len,h],coat:f.coat,family:f.family}
}

// Rings: flat [x0,z0,x1,z1,...], counter-clockwise seen from above.
export const ccw = ring => area(ring) > 0 ? ring : reverse(ring)
export function rect(cx,cz,hx,hz,yaw=0) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const at = (u,v) => [cx+u*c+v*s,cz-u*s+v*c]
  return ccw([at(-hx,-hz),at(hx,-hz),at(hx,hz),at(-hx,hz)].flat())
}
// A rectangle with its corners cut by k (an octagon when k is large).
export function chamfer(cx,cz,hx,hz,k,yaw=0) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const at = (u,v) => [cx+u*c+v*s,cz-u*s+v*c]
  return ccw([at(-hx+k,-hz),at(hx-k,-hz),at(hx,-hz+k),at(hx,hz-k),at(hx-k,hz),at(-hx+k,hz),at(-hx,hz-k),at(-hx,-hz+k)].flat())
}
// A rectangle whose corners step in twice: the deco "wedding cake" plan.
export function notched(cx,cz,hx,hz,k,yaw=0) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const at = (u,v) => [cx+u*c+v*s,cz-u*s+v*c]
  return ccw([at(-hx+k,-hz),at(hx-k,-hz),at(hx-k,-hz+k),at(hx,-hz+k),at(hx,hz-k),at(hx-k,hz-k),at(hx-k,hz),
    at(-hx+k,hz),at(-hx+k,hz-k),at(-hx,hz-k),at(-hx,-hz+k),at(-hx+k,-hz+k)].flat())
}
export function ngon(cx,cz,r,n,phase=0) {
  const out = []
  for (let k = 0; k < n; k++) { const a = phase+k*2*Math.PI/n; out.push(cx+r*Math.cos(a),cz+r*Math.sin(a)) }
  return ccw(out)
}
export function bounds(ring) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0,ring[i]); x1 = Math.max(x1,ring[i]); z0 = Math.min(z0,ring[i+1]); z1 = Math.max(z1,ring[i+1])
  }
  return {x0,x1,z0,z1,cx:(x0+x1)/2,cz:(z0+z1)/2}
}

// A flat face over the rings (outline first, then holes) at height y,
// facing up (or down).
export function lid(L,rings,y,st,{down=false,glow} = {}) {
  const contour = [], holes = [], points = []
  rings.forEach((ring,k) => {
    const list = []
    for (let i = 0; i < ring.length; i += 2) { list.push(new Vector2(ring[i],ring[i+1])); points.push(ring[i],ring[i+1]) }
    if (k) holes.push(list)
    else contour.push(...list)
  })
  const faces = ShapeUtils.triangulateShape(contour,holes)
  if (!faces.length) return
  const base = L.count
  const {x0,x1,z0,z1} = bounds(points)
  for (let i = 0; i < points.length; i += 2)
    L.point([points[i],y,points[i+1]],[0,down ? -1 : 1,0],[(points[i]-x0)/Math.max(1,x1-x0),(points[i+1]-z0)/Math.max(1,z1-z0)],st,glow)
  for (const [a,b,c] of faces) {
    const ax = points[2*a], az = points[2*a+1]
    const cross = (points[2*b]-ax)*(points[2*c+1]-az)-(points[2*b+1]-az)*(points[2*c]-ax)
    if ((cross < 0) !== down) L.idx.push(base+a,base+b,base+c)
    else L.idx.push(base+a,base+c,base+b)
  }
}

// Walls on every edge of a ring from y0 to y1. glow: [bottom,top] to
// fade a floodlight up the wall; face: a facade() for lit rooms.
export function walls(L,ring,y0,y1,st,{face,glow,skip} = {}) {
  const n = ring.length/2
  for (let k = 0; k < n; k++) {
    if (skip?.(k)) continue
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < .05) continue
    L.quad([ax,y0,az],[bx,y0,bz],[bx,y1,bz],[ax,y1,az],[(bz-az)/len,0,-(bx-ax)/len],st,
      {face:L.windows ? record(face,len,y1-y0) : null,glow:glow && [glow[0],glow[0],glow[1],glow[1]]})
  }
}

// A straight extrusion: walls and a lid.
export function prism(L,ring,y0,y1,st,{face,glow,top=st,cap=true} = {}) {
  walls(L,ring,y0,y1,st,{face,glow})
  if (cap) lid(L,[ring],y1,top,{glow:glow?.[1]})
}

// One straight wall run from (ax,az) to (bx,bz), facing away from
// (cx,cz): a segment of a ring wall, for facades cut around an
// opening where the whole edge cannot be drawn.
export function wallSegment(L,ax,az,bx,bz,y0,y1,st,cx,cz) {
  const len = Math.hypot(bx-ax,bz-az)
  if (len < .05) return
  let nx = (bz-az)/len, nz = -(bx-ax)/len
  if (((ax+bx)/2-cx)*nx+((az+bz)/2-cz)*nz < 0) { nx = -nx; nz = -nz }
  L.quad([ax,y0,az],[bx,y0,bz],[bx,y1,bz],[ax,y1,az],[nx,0,nz],st)
}

// A prism hollowed at ground level for an explorable interior
// (src/expansion/interiors.js): below cutY the walls and colliders
// follow `notch`, the footprint ring with the room's cavity cut into
// its facade edge, so the room's own glazed front and open doorway
// fill the opening and the player walks in off the sidewalk; above
// cutY the full ring stands as before, lid and all, so the upper
// mass is retained and nothing floats. Colliders match the drawing:
// the notched footprint below the cut, the whole footprint above it
// (colliderTop above y1 where a parapet or balustrade rides on top).
export function hollowPrism(L,shapes,ring,notch,y0,cutY,y1,st,
    {face,glow,colliderTop = y1} = {}) {
  walls(L,notch,y0,cutY,st,{face,glow})
  prism(L,ring,cutY,y1,st,{face,glow})
  footprint(shapes,[notch],WATER,cutY)
  footprint(shapes,[ring],cutY,colliderTop)
}

// A ring pushed out (positive) or in by d along its edge normals.
export function grow(ring,d) {
  const n = ring.length/2, out = []
  for (let k = 0; k < n; k++) {
    const p = (k+n-1)%n, q = (k+1)%n
    const ax = ring[2*k]-ring[2*p], az = ring[2*k+1]-ring[2*p+1], bx = ring[2*q]-ring[2*k], bz = ring[2*q+1]-ring[2*k+1]
    const la = Math.hypot(ax,az) || 1, lb = Math.hypot(bx,bz) || 1
    // Outward normals of the two edges meeting here, and their mitre.
    const n1 = [az/la,-ax/la], n2 = [bz/lb,-bx/lb]
    let mx = n1[0]+n2[0], mz = n1[1]+n2[1]
    const ml = Math.hypot(mx,mz) || 1
    mx /= ml; mz /= ml
    const cos = Math.max(.35,mx*n1[0]+mz*n1[1])
    out.push(ring[2*k]+mx*d/cos,ring[2*k+1]+mz*d/cos)
  }
  return out
}

// A band standing out round a ring at height y: its face, top and soffit.
// The top is flush with y, so whatever stands on the terrace inside is
// level with the collision top.
export function cornice(L,ring,y,st,{out=.5,h=.8,glow} = {}) {
  const big = grow(ring,out)
  walls(L,big,y-h,y,st,{glow:glow && [glow,glow]})
  lid(L,[big,reverse(ring)],y,st,{glow})
  lid(L,[big,reverse(ring)],y-h,{...st,ao:.7},{down:true})
}

// A low wall round a terrace, seen from both sides (the trim is two-sided).
export function parapet(L,ring,y,h,st,{glow} = {}) {
  walls(L,ring,y,y+h,st,{glow:glow && [glow,glow]})
}

// A solid between two rings of the same count: a hip, a frustum, a taper.
export function loft(L,lower,upper,y0,y1,st,{glow,cap=true,top=st} = {}) {
  if (lower.length !== upper.length) throw new Error('A loft joins rings with the same number of points')
  const n = lower.length/2
  for (let k = 0; k < n; k++) {
    const q = (k+1)%n
    const a = [lower[2*k],y0,lower[2*k+1]], b = [lower[2*q],y0,lower[2*q+1]]
    const c = [upper[2*q],y1,upper[2*q+1]], d = [upper[2*k],y1,upper[2*k+1]]
    const n0 = normal(a,b,c,d)
    if (!n0) continue
    L.quad(a,b,c,d,n0,st,{glow:glow && [glow[0],glow[0],glow[1],glow[1]]})
  }
  if (cap && area(upper) > .01) lid(L,[upper],y1,top,{glow:glow?.[1]})
}
function normal(a,b,c,d) {
  // Newell's method over the quad.
  const p = [a,b,c,d]
  let x = 0, y = 0, z = 0
  for (let i = 0; i < 4; i++) {
    const u = p[i], v = p[(i+1)%4]
    x += (u[1]-v[1])*(u[2]+v[2]); y += (u[2]-v[2])*(u[0]+v[0]); z += (u[0]-v[0])*(u[1]+v[1])
  }
  const l = Math.hypot(x,y,z)
  return l < 1e-9 ? null : [-x/l,-y/l,-z/l]
}

// A ring scaled about its centre (to make a loft's upper ring).
export function scale(ring,sx,sz=sx,cx,cz) {
  if (cx === undefined) ({cx,cz} = bounds(ring))
  const out = []
  for (let i = 0; i < ring.length; i += 2) out.push(cx+(ring[i]-cx)*sx,cz+(ring[i+1]-cz)*sz)
  return out
}

// A faceted drum from r0 at y0 to r1 at y1 with n sides; a spike when r1 is 0.
export function drum(L,x,z,y0,y1,r0,r1,n,st,{glow,cap=true,phase=Math.PI/n} = {}) {
  const lower = ngon(x,z,r0,n,phase), upper = r1 > 0 ? ngon(x,z,r1,n,phase) : new Array(2*n).fill(0).map((_,i) => i%2 ? z : x)
  loft(L,lower,upper,y0,y1,st,{glow,cap:cap && r1 > 0})
}

// A box standing on y0, turned by yaw about its centre.
export function box(L,x,y0,z,w,h,d,st,{yaw=0,glow,face} = {}) {
  prism(L,rect(x,z,w/2,d/2,yaw),y0,y0+h,st,{glow,face})
}

// A thin rod between two points (four sides).
export function rod(L,a,b,r,st,{glow} = {}) {
  const d = [b[0]-a[0],b[1]-a[1],b[2]-a[2]], len = Math.hypot(...d)
  if (!len) return
  const t = d.map(v => v/len)
  let u = Math.abs(t[1]) < .9 ? [0,1,0] : [1,0,0]
  let s = [t[1]*u[2]-t[2]*u[1],t[2]*u[0]-t[0]*u[2],t[0]*u[1]-t[1]*u[0]]
  const sl = Math.hypot(...s); s = s.map(v => v/sl)
  u = [s[1]*t[2]-s[2]*t[1],s[2]*t[0]-s[0]*t[2],s[0]*t[1]-s[1]*t[0]]
  const corner = (p,i) => {
    const a = i*Math.PI/2+Math.PI/4, c = Math.cos(a)*r, q = Math.sin(a)*r
    return [p[0]+s[0]*c+u[0]*q,p[1]+s[1]*c+u[1]*q,p[2]+s[2]*c+u[2]*q]
  }
  for (let i = 0; i < 4; i++) {
    const a0 = corner(a,i), a1 = corner(a,i+1), b1 = corner(b,i+1), b0 = corner(b,i)
    const m = i*Math.PI/2+Math.PI/2, nn = [s[0]*Math.cos(m)+u[0]*Math.sin(m),s[1]*Math.cos(m)+u[1]*Math.sin(m),s[2]*Math.cos(m)+u[2]*Math.sin(m)]
    L.quad(a0,a1,b1,b0,nn,st,{glow:glow && [glow,glow,glow,glow]})
  }
}

// Collision shapes, in the form the island's tiles hand the motion
// geometry: boxes {x,y,z,w,h,d,yaw} and columns {x,y,z,r,h}, all
// buildings the player can land on, climb and anchor to.
export function block(shapes,cx,cz,hx,hz,y0,y1,yaw=0) {
  shapes.push({x:cx,y:(y0+y1)/2,z:cz,w:2*hx,h:y1-y0,d:2*hz,yaw,tag:'building',grip:true})
}
export function column(shapes,x,z,y0,y1,r) {
  shapes.push({x,y:(y0+y1)/2,z,r,w:2*r,d:2*r,h:y1-y0,yaw:0,tag:'building',grip:true})
}
// Boxes covering an irregular footprint, cut along its own grain.
// Off-grain edges get slabs along them, so the boxes meet the drawn walls.
export function footprint(shapes,rings,y0,y1) {
  for (const b of cover(rings,-grain(rings[0])))
    shapes.push({x:b.x,y:(y0+y1)/2,z:b.z,w:b.w,h:y1-y0,d:b.d,yaw:b.yaw,tag:'building',grip:true})
}
// The collision for loft(): the surface between two rings of the same
// count, as steps of about `step` metres, each cut from the ring at its top
// (inside a surface that draws in as it climbs). holes: rings left open
// all the way up (a courtyard).
export function lofted(shapes,lower,upper,y0,y1,step = 2,holes = []) {
  const n = Math.max(1,Math.ceil((y1-y0)/step))
  for (let k = 0; k < n; k++) {
    const f = (k+1)/n, ring = lower.map((v,i) => v+(upper[i]-v)*f)
    footprint(shapes,[ring,...holes],y0+(y1-y0)*k/n,y0+(y1-y0)*f)
  }
}
// The collision for drum(): a round column, or for a drum that tapers a
// stack of them about `step` metres high, each as wide as the drum at its top.
export function turned(shapes,x,z,y0,y1,r0,r1,step = 2) {
  const n = r0 === r1 ? 1 : Math.max(1,Math.ceil((y1-y0)/step))
  for (let k = 0; k < n; k++) {
    const f = (k+1)/n
    column(shapes,x,z,y0+(y1-y0)*k/n,y0+(y1-y0)*f,Math.max(.3,r0+(r1-r0)*f))
  }
}
// The collision for a sphere() of radius r across and h up, centred at y:
// round steps, each as wide as the sphere at its narrower end; the upper
// half only, or the whole when it shows below its middle too.
export function dome(shapes,x,y,z,r,h,{step = 1.5,whole = false} = {}) {
  const n = Math.max(1,Math.ceil(h/step))
  for (let k = 0; k < n; k++) {
    const t = (k+1)/n, w = Math.max(.3,r*Math.sqrt(1-t*t))
    column(shapes,x,z,y+h*k/n,y+h*t,w)
    if (whole) column(shapes,x,z,y-h*t,y-h*k/n,w)
  }
}

// The highest collision top under (x,z), or null: a quick check of what a
// landing there would meet (the game's own shapes do the real work).
export function groundAt(shapes,x,z) {
  let best = null
  for (const s of shapes) {
    const top = s.y+s.h/2
    let hit
    if (s.r) hit = Math.hypot(x-s.x,z-s.z) <= s.r
    else {
      const c = Math.cos(s.yaw || 0), q = Math.sin(s.yaw || 0), dx = x-s.x, dz = z-s.z
      const u = dx*c-dz*q, v = dx*q+dz*c
      hit = Math.abs(u) <= s.w/2 && Math.abs(v) <= s.d/2
    }
    if (hit && (best === null || top > best)) best = top
  }
  return best
}

// A landmark's built parts as geometries: the near walls (lit rooms) and
// trim (painted, lit crowns), the far silhouette, and the shapes.
// detail: a finished geometry for the trim material (from the city's batch);
// far may be a layer or a finished geometry.
export function finish({walls,trim,detail,far,shapes}) {
  const farGeometry = far?.isBufferGeometry ? far : far?.geometry() ?? null
  const count = g => g ? g.index.count/3 : 0
  const near = {walls:walls?.geometry() ?? null,trim:trim?.geometry() ?? null,detail:detail ?? null}
  return {
    near,
    far:farGeometry,
    shapes,
    triangles:{near:count(near.walls)+count(near.trim)+count(near.detail),far:count(farGeometry)}
  }
}

// Relief for the city's batch: each edge of a ring as a frame at its middle,
// local +x along it and +z outward (fn gets the batch and the edge's length).
export function edges(b,ring,fn,min = 0) {
  const n = ring.length/2
  let cx = 0, cz = 0
  for (let i = 0; i < n; i++) { cx += ring[2*i]/n; cz += ring[2*i+1]/n }
  for (let k = 0; k < n; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < min || len < .01) continue
    let nx = (bz-az)/len, nz = -(bx-ax)/len
    const mx = (ax+bx)/2, mz = (az+bz)/2
    if ((mx-cx)*nx+(mz-cz)*nz < 0) { nx = -nx; nz = -nz }
    b.push(mx,0,mz,Math.atan2(nx,nz))
    fn(b,len,k)
    b.pop()
  }
}

// Vertical fins standing proud of every face, `step` apart, y0 to y1.
export function fins(b,ring,y0,y1,st,{step = 3,w = .3,d = .5,out = 0,min = 2} = {}) {
  edges(b,ring,(b,len) => {
    const n = Math.max(1,Math.round(len/step))
    for (let i = 0; i <= n; i++) b.box(-len/2+i*len/n,(y0+y1)/2,out+d/2,w,y1-y0,d,st)
  },min)
}

// Horizontal bands round a ring at each height in ys.
export function bands(b,ring,ys,st,{h = .5,d = .4,out = 0} = {}) {
  edges(b,ring,(b,len) => { for (const y of ys) b.box(0,y,out+d/2,len+d,h,d,st) })
}

// A lit line along the edges of a ring at height y.
export function outline(b,ring,y,st,r = .15) {
  const n = ring.length/2
  for (let i = 0; i < n; i++)
    b.rod([ring[2*i],y,ring[2*i+1]],[ring[2*((i+1)%n)],y,ring[2*((i+1)%n)+1]],r,st,4)
}

// Heights from y0 to y1 every step (excluding the ends).
export const every = (y0,y1,step) => {
  const out = []
  for (let y = y0+step; y < y1-.2; y += step) out.push(y)
  return out
}

// A finished batch geometry with its bounds.
export function done(b) {
  const g = b.geometry(true)
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}

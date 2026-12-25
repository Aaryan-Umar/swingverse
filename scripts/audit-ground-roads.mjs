// Audit: ground polygons (park lawns, building pavement bands, lot
// strips, plaza paving, Sunset lot blanks) against the carriageways
// they must not cover. Run: node scripts/audit-ground-roads.mjs
//
// "Geometric" counts sample the polygon on a grid and ask
// overCarriageway (road/posts.js: inside the drawn kerb by >0.3 m).
// "Visible over asphalt" applies the layer heights: before the fix the
// lawns sat at STREET+.06 and the building pavement band at +.11, both
// over the road sheet at +.015, so geometric overlap was grass/paving
// drawn over junctions and crosswalks. Now LAWN_LIFT and the pavement
// band sit under the sheet (LIFT), so the same outlines show asphalt
// wherever a carriageway is drawn; raised paving (lot strips, Times
// Square) is instead trimmed/broken clear, and counted directly.
import {readFileSync,readdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {readPlan} from '../src/island/plan.js'
import {parks,contains} from '../src/island/park/shapes.js'
import {inside,offset,area} from '../src/island/polygon.js'
import {overCarriageway} from '../src/island/road/posts.js'
import {LIFT,LAWN_LIFT,sides} from '../src/island/road/page.js'
import {decodeTile,decodeBase,TILE} from '../src/island/format.js'
import {parkFilter} from '../src/island/seams.js'
import {bandAt,STREET} from '../src/island/build.js'
import {SMALL} from '../src/island/classify.js'
import {PAVEMENT,measureKerbs} from '../src/island/dress/streets.js'
import {Footprints} from '../src/island/dress/common.js'
import {lotStrips} from '../src/island/plazas.js'
import {timesPlaza} from '../src/island/landmarks/times.js'
import {gridPlan,atlas,tileCorners} from '../src/world/street/paving.js'

const data = new URL('../data/island/',import.meta.url)
const read = name => readFileSync(new URL(name,data))
const plan = readPlan(JSON.parse(read('plan.json').toString()))
const index = JSON.parse(read('index.json').toString())

console.log(`heights over STREET: lawn ${LAWN_LIFT}, building pavement ${(LIFT-.008).toFixed(3)}, road sheet ${LIFT}, lot paving .10, pavement slabs .15`)
console.log(`plan: ${plan.streets.length} streets, ${plan.junctions.length} junctions`)

// Sample a ring set on a grid; count sampled m² inside a carriageway.
function overlap(rings,step) {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9
  for (const ring of rings) for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0,ring[i]); x1 = Math.max(x1,ring[i])
    z0 = Math.min(z0,ring[i+1]); z1 = Math.max(z1,ring[i+1])
  }
  let bad = 0
  for (let x = x0+step/2; x < x1; x += step) for (let z = z0+step/2; z < z1; z += step)
    if (inside(rings,x,z) && overCarriageway(plan,x,z) > 0) bad++
  return bad*step*step
}

// Named parks.
{
  const rows = parks().list.map(p => ({name:p.name,m2:overlap(p.rings,p.area > 150000 ? 4 : 2)}))
    .filter(r => r.m2 > 0).sort((a,b) => b.m2-a.m2)
  const total = rows.reduce((s,r) => s+r.m2,0)
  console.log(`\nnamed parks: ${rows.length}/${parks().list.length} outlines overlap a drawn carriageway, ~${total} m² sampled`)
  console.log('  largest:',rows.slice(0,8).map(r => `${r.name} ${r.m2}`).join('; '))
  console.log(`  visible grass over asphalt: before ~${total} m² (lawn .06 over sheet .015), after 0 (lawn ${LAWN_LIFT} under sheet ${LIFT})`)
  const suppressed = plan.streets.filter(s => {
    const p = s.points
    return s.oneway === 2 && contains((p[0]+p[p.length-2])/2,(p[1]+p[p.length-1])/2)
  })
  console.log(`  no-traffic park streets given no road sheet: ${suppressed.length} (${suppressed.map(s => s.name).join(', ')})`)
}

// Base park shapes the named grounds do not replace.
{
  const raw = gunzipSync(read(index.files.base))
  const shapes = decodeBase(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
  const replaced = parkFilter()
  const drawn = shapes.filter(s => s.kind === 1 && !replaced?.(s.rings))
  const rows = drawn.map(s => overlap(s.rings,2)).filter(m2 => m2 > 0)
  console.log(`\nbase parks drawn: ${drawn.length}, ${rows.length} overlap a carriageway, ~${rows.reduce((a,b) => a+b,0)} m² sampled; visible after: 0 (same LAWN_LIFT)`)
}

// Tiles: building pavement bands and lot strips.
{
  const files = readdirSync(data).filter(n => /^t-?\d+_-?\d+-/.test(n))
  let buildings = 0, lids = 0, lidsOver = 0, lidM2 = 0
  const stripCount = {before:[0,0,0],after:[0,0,0]} // strips, strips over, sampled bad points
  const sampleStrip = s => {
    let bad = 0
    const len = Math.hypot(s.x1-s.x0,s.z1-s.z0)
    for (let a = 0; a <= 1; a += 1/Math.max(1,len)) for (let o = s.from; o <= s.to; o += 1) {
      const x = s.x0+(s.x1-s.x0)*a+s.nx*o, z = s.z0+(s.z1-s.z0)*a+s.nz*o
      if (overCarriageway(plan,x,z) > .3) bad++
    }
    return bad
  }
  for (const f of files) {
    const raw = gunzipSync(read(f))
    const t = decodeTile(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
    for (let b = 0; b < t.count; b++) {
      buildings++
      if (t.family[b] === SMALL && t.height[b]/10 <= 3) continue
      const kerb = offset(t.rings[b][0],PAVEMENT,1.6)
      if (!(area(kerb) > 0)) continue
      lids++
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9
      for (let i = 0; i < kerb.length; i += 2) {
        x0 = Math.min(x0,kerb[i]); x1 = Math.max(x1,kerb[i])
        z0 = Math.min(z0,kerb[i+1]); z1 = Math.max(z1,kerb[i+1])
      }
      if (x1-x0 > 200 || z1-z0 > 200) continue
      let bad = 0
      for (let x = x0+1; x < x1; x += 2) for (let z = z0+1; z < z1; z += 2)
        if (inside([kerb],x,z) && !inside(t.rings[b],x,z) && overCarriageway(plan,x,z) > .3) bad++
      if (bad) { lidsOver++; lidM2 += bad*4 }
    }
    // Lot strips, kerbs measured as dress/tile.js measures them.
    const inPark = s => { const p = s.points, m = (p.length>>2)<<1; return contains(p[m],p[m+1]) }
    const near = (t.streets ?? []).filter(s => !inPark(s))
    measureKerbs(near,new Footprints(t.rings),{band:bandAt(index.bands,(t.i+.5)*TILE)})
    for (const [label,strips] of [['before',lotStrips(t)],['after',lotStrips(t,plan)]]) {
      const c = stripCount[label]
      for (const s of strips) {
        c[0]++
        const bad = sampleStrip(s)
        if (bad) { c[1]++; c[2] += bad }
      }
    }
  }
  console.log(`\nbuilding pavement bands: ${lidsOver}/${lids} of ${buildings} buildings overlap a carriageway, ~${lidM2} m² sampled (2 m grid, band outside footprint)`)
  console.log(`  visible paving over asphalt: before ~${lidM2} m² (band .11 over sheet .015), after 0 (band ${(LIFT-.008).toFixed(3)} under sheet ${LIFT})`)
  for (const label of ['before','after']) {
    const [n,over,bad] = stripCount[label]
    console.log(`lot strips ${label}: ${over}/${n} strips sampled over a carriageway, ${bad} bad sample points (1 m grid)`)
  }
}

// Times Square plaza paving over the cross streets (Broadway itself is
// the pedestrianised plaza). Before: the old whole-segment quad,
// replicated; after: the built geometry's paving-height triangles.
{
  const legs = []
  for (const s of plan.streets) {
    if (s.name === 'BROADWAY' || !s.points) continue
    const [right,left] = sides(s), p = s.points
    for (let i = 2; i < p.length; i += 2) legs.push([p[i-2],p[i-1],p[i],p[i+1],right,left])
  }
  const overCross = (x,z) => legs.some(([ax,az,bx,bz,right,left]) => {
    const dx = bx-ax, dz = bz-az, l2 = dx*dx+dz*dz
    if (!l2 || Math.abs(x-ax) > 60 && Math.abs(x-bx) > 60) return false
    const t = ((x-ax)*dx+(z-az)*dz)/l2
    if (t < 0 || t > 1) return false
    const cross = (dx*(z-az)-dz*(x-ax))/Math.sqrt(l2)
    return Math.abs(cross) < (cross > 0 ? right : left)-.3
  })
  const BROADWAY = [[690,-449],[772,-466],[852,-482],[933,-500],[1011,-524],[1089,-545]]
  let before = 0
  for (let i = 0; i < BROADWAY.length-1; i++) {
    const [ax,az] = BROADWAY[i], [bx,bz] = BROADWAY[i+1]
    const len = Math.hypot(bx-ax,bz-az), ux = (bx-ax)/len, uz = (bz-az)/len
    for (let a = -1; a < len+1; a++) for (let c = -11; c < 11; c++)
      if (overCross(ax+ux*a+uz*c,az+uz*a-ux*c)) before++
  }
  const built = timesPlaza.build()
  const pos = built.near.detail.attributes.position.array
  const idx = built.near.detail.index?.array
  let after = 0
  const tri = (a,b,c) => {
    const ys = [pos[3*a+1],pos[3*b+1],pos[3*c+1]]
    if (Math.min(...ys) < STREET+.05 || Math.max(...ys) > STREET+.08) return
    const area2 = Math.abs((pos[3*b]-pos[3*a])*(pos[3*c+2]-pos[3*a+2])-(pos[3*c]-pos[3*a])*(pos[3*b+2]-pos[3*a+2]))/2
    const n = Math.max(1,Math.round(Math.sqrt(area2)))
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n-i; j++) {
      const u = i/n, v = j/n
      const x = pos[3*a]+(pos[3*b]-pos[3*a])*u+(pos[3*c]-pos[3*a])*v
      const z = pos[3*a+2]+(pos[3*b+2]-pos[3*a+2])*u+(pos[3*c+2]-pos[3*a+2])*v
      if (overCross(x,z)) after += area2/((n+1)*(n+2)/2)
    }
  }
  if (idx) for (let i = 0; i < idx.length; i += 3) tri(idx[i],idx[i+1],idx[i+2])
  else for (let i = 0; i < pos.length/3; i += 3) tri(i,i+1,i+2)
  console.log(`\nTimes Square plaza paving over cross streets: before ~${before} m² (whole-segment quad, replicated), after ~${Math.round(after)} m² (built geometry)`)
}

// Sunset (and its borough extension): lot blanks against road tiles.
for (const borough of [false,true]) {
  const {tiles,blanks,caps} = gridPlan({borough})
  const rects = tiles.map(t => {
    const cs = tileCorners({...t,width:atlas[t.key][2]},0)
    const xs = cs.map(c => c[0]), zs = cs.map(c => c[2])
    return [Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)]
  })
  let overlaps = 0, m2 = 0
  for (const [x0,x1,z0,z1] of blanks) for (const [a,b,c,d] of rects) {
    const w = Math.min(x1,b)-Math.max(x0,a), h = Math.min(z1,d)-Math.max(z0,c)
    if (w > 1e-6 && h > 1e-6) { overlaps++; m2 += w*h }
  }
  console.log(`\nSunset${borough ? ' extended' : ''}: ${tiles.length} road tiles, ${blanks.length} lot blanks, ${caps.length} caps; blank/road overlaps ${overlaps} (${m2} m²)`)
}

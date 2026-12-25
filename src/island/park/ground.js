// The island's parks as the grounds registry takes them: every park the
// data holds, drawn with its lawns and meadows, paths and drives, lakes
// with stone banks, the low stone wall round the big park and the arch at
// the foot of Fifth Avenue, and far off a painted mass of crowns over the
// woods. The trees, lamps and rocks themselves, and every collision box,
// come with the tiles' dressing (dress.js), streamed by distance. All of
// it stands at street level: it can be run across and landed on.
import {Color,Group,ShapeUtils,Vector2,Mesh,Vector3} from 'three'
import {Batch} from '../../world/batch.js'
import {keep} from '../../render/keep.js'
import {TILE} from '../format.js'
import {parks,contains} from './shapes.js'
import {plantPark,meadowRings,wallStretches,archBlocks,ARCH,WALL} from './plant.js'
import {kinds} from '../dress/kit.js'
import {features} from './features.js'
import {addWalks} from './walks.js'
import {hues} from '../../world/trees.js'
import {LAWN_LIFT} from '../road/page.js'

// The home map's park colours: its turf and the meadow's longer grass;
// the gravel of the walks and the darker setts along their edges.
const hex = h => [(h>>16&255)/255,(h>>8&255)/255,(h&255)/255]
const lawn = hex(0x71884a), meadow = hex(0x8a9a50), gravel = [.5,.48,.5], setts = [.36,.33,.37]
const tarmac = [.31,.29,.34], bank = [.4,.35,.38]

// A flat face at height y over rings (outline first, then holes), up.
function lid(b,rings,y,style) {
  const contour = [], holes = []
  rings.forEach((ring,k) => {
    const list = []
    for (let i = 0; i < ring.length; i += 2) list.push(new Vector2(ring[i],ring[i+1]))
    if (k) holes.push(list)
    else contour.push(...list)
  })
  const points = [...contour,...holes.flat()]
  for (const [a,c,d] of ShapeUtils.triangulateShape(contour,holes)) {
    const A = points[a], C = points[c], D = points[d]
    const up = (C.x-A.x)*(D.y-A.y)-(C.y-A.y)*(D.x-A.x) < 0
    const [p,q] = up ? [C,D] : [D,C]
    b.tri([A.x,y,A.y],[p.x,y,p.y],[q.x,y,q.y],style)
  }
}

function ribbon(layer,points,width,y,style) {
  const h = width/2
  for (let i = 2; i < points.length; i += 2) {
    const ax = points[i-2], az = points[i-1], bx = points[i], bz = points[i+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < .05) continue
    const ux = (bx-ax)/len, uz = (bz-az)/len, nx = -uz*h, nz = ux*h
    // Run a little past each end so the joints close.
    const sx = ax-ux*h*.8, sz = az-uz*h*.8, ex = bx+ux*h*.8, ez = bz+uz*h*.8
    layer.quad([sx+nx,y,sz+nz],[ex+nx,y,ez+nz],[ex-nx,y,ez-nz],[sx-nx,y,sz-nz],style)
  }
}

// A line of points moved sideways by d (left of travel positive).
function offset(points,d) {
  const out = new Float32Array(points.length), n = points.length/2
  for (let i = 0; i < n; i++) {
    const a = Math.max(0,i-1), b = Math.min(n-1,i+1)
    const dx = points[2*b]-points[2*a], dz = points[2*b+1]-points[2*a+1], len = Math.hypot(dx,dz) || 1
    out[2*i] = points[2*i]-dz/len*d
    out[2*i+1] = points[2*i+1]+dx/len*d
  }
  return out
}

function wall(b,park,y) {
  const style = {color:[.52,.47,.47],kind:'stone'}, cap = {color:[.62,.57,.55],kind:'stone'}
  for (const [x0,z0,x1,z1,ix,iz] of wallStretches(park)) {
    // Outer face, inner face, coping.
    b.quad([x0,y,z0],[x1,y,z1],[x1,y+WALL,z1],[x0,y+WALL,z0],style)
    b.quad([x1+ix,y,z1+iz],[x0+ix,y,z0+iz],[x0+ix,y+WALL,z0+iz],[x1+ix,y+WALL,z1+iz],style)
    b.quad([x0-ix*.15,y+WALL,z0-iz*.15],[x1-ix*.15,y+WALL,z1-iz*.15],[x1+ix*1.15,y+WALL,z1+iz*1.15],[x0+ix*1.15,y+WALL,z0+iz*1.15],cap)
  }
}

// The arch: two piers and the attic as the collision has them, the vault
// between, cornices and a plinth.
function arch(b,at,y) {
  const stone = {color:0xe2d7cd,kind:'stone'}, shade = {color:0xbcb0a8,kind:'stone'}
  const {W,D,open,rise,top,back} = ARCH
  const x = at[0]-back, z = at[1]
  for (const [bx,by,bz,w,h,d] of archBlocks(at)) b.box(bx,y+by,bz,w,h,d,stone)
  for (const s of [-1,1]) b.box(x,y+.7,z+s*(open/2+(W-open)/4),D+.7,1.4,(W-open)/2+.7,shade)
  // The vault: blocks round a half circle over the opening.
  const segs = 12, r = open/2
  for (let k = 0; k < segs; k++) {
    const a0 = Math.PI*k/segs, a1 = Math.PI*(k+1)/segs
    b.beam([x,y+rise-r+Math.sin(a0)*r,z+Math.cos(a0)*r],[x,y+rise-r+Math.sin(a1)*r,z+Math.cos(a1)*r],D-.4,.8,shade)
  }
  // Fill over the vault up to the attic.
  for (const s of [-1,1]) b.box(x,y+rise-r/2,z+s*r*.8,D-.2,r,r*.4,stone)
  b.box(x,y+rise+.4,z,D+.6,.8,W+.6,shade)
  b.box(x,y+top-.5,z,D+1,1,W+1,shade)
  b.box(x,y+top-4,z,D+.3,.5,W+.3,shade)
}

// The far view of the woods: one painted crown mass per few trees. The
// crowns of a five kilometre square are one mesh, drawn in one go; each
// tile's share of it is left out of the mesh's index while the tile's own
// trees stand there.
const CELL = 20
function canopy(chunks,y,material) {
  const b = new Batch()
  const tint = new Color()
  for (const c of chunks) {
    // The chunk's crowns are a run of the index.
    const from = b.indexCount
    for (const t of c.trees) {
      const hue = hues[t.hue % hues.length]
      tint.setRGB(hue[0]*.5*t.light,hue[1]*.5*t.light,hue[2]*.5*t.light)
      const r = 7+t.height*.28
      b.sphere(t.x,y+t.height*.66,t.z,r,t.height*.3,r,{color:[tint.r,tint.g,tint.b],kind:'leaf'},6,3)
    }
    c.run = [from,b.indexCount]
    c.shown = c.wanted = -1
  }
  const geometry = b.geometry(true)
  const all = geometry.index.array.slice()
  keep(geometry.index)
  geometry.setDrawRange(0,0)
  // Only the index is written again: the rest is let go once on the card.
  geometry.computeBoundingSphere()
  for (const a of Object.values(geometry.attributes)) a.onUpload(function () { this.array = null })
  const m = new Mesh(geometry,material)
  m.matrixAutoUpdate = false
  m.castShadow = false
  m.visible = false
  // Its index is written again as tiles come and go.
  m.userData.dynamic = true
  // Draw each chunk as wanted (c.wanted: -1 not at all, 0 drawn), if that changed.
  const show = () => {
    if (chunks.every(c => c.shown === c.wanted)) return
    const index = geometry.index
    let n = 0
    for (const c of chunks) {
      c.shown = c.wanted
      if (c.shown < 0) continue
      const [from,to] = c.run
      index.array.set(all.subarray(from,to),n)
      n += to-from
    }
    geometry.setDrawRange(0,n)
    index.needsUpdate = true
    m.visible = n > 0
  }
  return {mesh:m,chunks,show}
}

// The paved courts, the rink and the ball fields' infields (clay round a
// grass diamond, a mound in the middle), flat on the lawn; the rink's
// boards and the fields' backstops standing.
// solids: the colliders of what stands up (boards, backstops), as drawn.
function setPieces(flat,stand,y,solids = []) {
  const f = features()
  const rect = (x,z,w,d,h,style) => flat.quad([x-w/2,y+h,z-d/2],[x-w/2,y+h,z+d/2],[x+w/2,y+h,z+d/2],[x+w/2,y+h,z-d/2],style)
  const disc = (x,z,r,h,style,n = 32) => {
    for (let k = 0; k < n; k++) {
      const a = k/n*6.2832, c = (k+1)/n*6.2832
      flat.tri([x,y+h,z],[x+r*Math.sin(a),y+h,z+r*Math.cos(a)],[x+r*Math.sin(c),y+h,z+r*Math.cos(c)],style)
    }
  }
  for (const p of f.plazas) {
    // Pale paving, as the home map's mall and squares (sand: the island's
    // pavement glaze would turn stone blue), the Mall with its kerbs and a
    // band of lighter slabs down the middle.
    // (grey, of the value of the home map's walks under the island's light)
    const style = {color:[.47,.46,.5],kind:'sand'}
    if (p.round) disc(p.x,p.z,p.w/2,.11,style,40)
    else rect(p.x,p.z,p.w,p.d,.11,style)
    if (p.mall) {
      rect(p.x,p.z,p.w,.6,.115,{color:[.62,.56,.42],kind:'sand'})
      for (const s of [-1,1]) rect(p.x,p.z+s*(p.d/2-.2),p.w,.4,.12,{color:[.42,.37,.4],kind:'sand'})
    }
  }
  for (const r of f.rinks) {
    rect(r.x,r.z,r.w,r.d,.12,{color:[.82,.9,.96],kind:'glass',glow:.06})
    const boards = {color:[.92,.9,.86],kind:'paint'}
    for (const [x,z,w,d] of [[r.x,r.z-r.d/2,r.w,.2],[r.x,r.z+r.d/2,r.w,.2],[r.x-r.w/2,r.z,.2,r.d],[r.x+r.w/2,r.z,.2,r.d]]) {
      stand.box(x,y+.55,z,w,1.1,d,boards)
      solids.push([x,y+.55,z,Math.max(w,.3),1.1,Math.max(d,.3),0,0])
    }
  }
  const clay = {color:[.66,.45,.33],kind:'sand'}, base = {color:[.95,.94,.9],kind:'paint'}
  for (const b of f.fields) {
    // The infield: a fan of clay from home plate, a quarter turn wide.
    const n = 10, r = 30
    for (let k = 0; k < n; k++) {
      const a = b.yaw-.785+1.571*k/n, c = b.yaw-.785+1.571*(k+1)/n
      flat.tri([b.x,y+.12,b.z],[b.x+r*Math.sin(a),y+.12,b.z+r*Math.cos(a)],[b.x+r*Math.sin(c),y+.12,b.z+r*Math.cos(c)],clay)
    }
    // Home and the three bases, on the square turned toward the outfield.
    const u1 = [Math.sin(b.yaw-.785),Math.cos(b.yaw-.785)], u2 = [Math.sin(b.yaw+.785),Math.cos(b.yaw+.785)]
    // The grass of the infield inside the base paths, the clay showing round
    // it and along the paths, and the pitcher's mound in the middle.
    const sq = (p,q) => [b.x+19.4*(p*u1[0]+q*u2[0]),y+.13,b.z+19.4*(p*u1[1]+q*u2[1])]
    const grass = {color:meadow,kind:'leaf'}
    flat.quad(sq(.13,.13),sq(.87,.13),sq(.87,.87),sq(.13,.87),grass)
    flat.quad(sq(.13,.87),sq(.87,.87),sq(.87,.13),sq(.13,.13),grass)
    const [mx,,mz] = sq(.5,.5)
    disc(mx,mz,2.7,.14,clay,16)
    for (const [p,q] of [[0,0],[1,0],[1,1],[0,1]])
      stand.box(b.x+19.4*(p*u1[0]+q*u2[0]),y+.16,b.z+19.4*(p*u1[1]+q*u2[1]),.5,.08,.5,base,b.yaw)
    // A backstop behind home plate.
    stand.box(b.x-Math.sin(b.yaw)*4,y+2,b.z-Math.cos(b.yaw)*4,10,4,.06,{color:[.38,.4,.42],kind:'iron'},b.yaw)
    solids.push([b.x-Math.sin(b.yaw)*4,y+2,b.z-Math.cos(b.yaw)*4,10,4,.3,b.yaw,0])
  }
}

export const ground = {
  id:'parks',name:'Parks',contains,
  build(api) {
    const {ctx,STREET} = api
    const low = !!ctx.low
    const {list,central,arch:archAt} = parks()
    const group = new Group()
    group.name = 'Island parks'
    const water = []
    const lawns = new Batch(), surface = new Batch(), stone = new Batch()
    const chunks = new Map()
    for (const park of list) {
      const isCentral = park === central
      // Lawns, with the lakes cut out. Under the road sheet
      // (road/page.js LAWN_LIFT): a park outline in the data often runs
      // across the carriageway at its edge, and the asphalt, not the
      // grass, is what a junction shows.
      const shade = .92+.16*((park.index*7)%5)/4
      lid(lawns,[...park.rings,...park.water.map(w => w.rings[0])],STREET+LAWN_LIFT,{color:lawn.map(c => c*shade),kind:'leaf'})
      for (const w of park.water) {
        // Above the island's land, which runs under the parks; the lawn's hole shows it.
        water.push({rings:w.rings,y:STREET+.02})
        for (const ring of w.rings) {
          const n = ring.length/2
          for (let k = 0; k < n; k++) {
            const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
            if (Math.hypot(bx-ax,bz-az) < .05) continue
            surface.quad([ax,STREET,az],[bx,STREET,bz],[bx,STREET+.22,bz],[ax,STREET+.22,az],{color:bank,kind:'stone'})
          }
        }
      }
      addWalks(park,isCentral)
      for (const p of park.paths) {
        const drive = p.kind === 1
        ribbon(surface,p.points,p.width,STREET+(drive ? .1 : .09),drive ? {color:tarmac,kind:'asphalt'} : {color:gravel,kind:'sand'})
        // A line of setts at either side of a footpath.
        if (!drive) for (const side of [-1,1]) ribbon(surface,offset(p.points,side*p.width/2),.28,STREET+.102,{color:setts,kind:'sand'})
      }
      if (isCentral) {
        wall(stone,park,STREET)
        for (const ring of meadowRings(park)) lid(lawns,[ring],STREET+LAWN_LIFT+.002,{color:meadow,kind:'leaf'})
      }
      // The crowns seen from afar, for the larger parks (the big park's
      // closer woods thinned to the same count of crowns as before).
      if (park.area > 6000) for (const t of plantPark(park,{central:isCentral,low,thin:isCentral ? 2.8 : 1.8}).trees) {
        const key = Math.floor(t.x/TILE)+','+Math.floor(t.z/TILE)
        let c = chunks.get(key)
        if (!c) chunks.set(key,c = {x:(Math.floor(t.x/TILE)+.5)*TILE,z:(Math.floor(t.z/TILE)+.5)*TILE,trees:[]})
        c.trees.push(t)
      }
    }
    if (archAt) arch(stone,archAt,STREET)
    const colliders = []
    setPieces(surface,stone,STREET,colliders)
    for (const [b,name,shadow] of [[lawns,'lawns',false],[surface,'paths and banks',false],[stone,'walls and arch',true]]) {
      const geometry = b.geometry(true)
      if (!geometry.attributes.position?.count) continue
      const m = new Mesh(geometry,api.materials.trim)
      m.name = 'Island parks · '+name
      m.matrixAutoUpdate = false
      m.receiveShadow = true
      m.castShadow = shadow
      group.add(m)
    }
    // Crowns stand in until the tile's trees come: past the tree kind's reach.
    const reach = kinds.tree.reach[low ? 'low' : 'high']
    const cells = new Map()
    for (const [key,c] of chunks) {
      const [i,j] = key.split(',').map(Number), cell = Math.floor(i/CELL)+','+Math.floor(j/CELL)
      if (!cells.has(cell)) cells.set(cell,[])
      cells.get(cell).push(c)
    }
    const woods = [...cells.values()].map(list => canopy(list,STREET,api.materials.trim))
    for (const w of woods) {
      w.mesh.name = 'Island parks · crowns'
      group.add(w.mesh)
    }
    const seen = new Vector3(Infinity,0,0)
    ctx.tick?.((t,dt,camera,p) => {
      if (!p || seen.distanceToSquared(p) < 16*16) return
      seen.copy(p)
      for (const w of woods) {
        for (const c of w.chunks) {
          const d = Math.hypot(Math.max(Math.abs(c.x-p.x)-TILE/2,0),Math.max(Math.abs(c.z-p.z)-TILE/2,0))
          c.wanted = d < reach-10 ? -1 : 0
        }
        w.show()
      }
    })
    // The lawns are stood on wherever they are drawn, landfill and piers past
    // the island's outline included.
    return {items:[group],colliders,water,land:list.map(p => p.rings)}
  }
}

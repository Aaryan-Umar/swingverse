// The rivers' mirror, in the manner of today's river (its reflection.js):
// plain silhouettes of the island's waterfront and tall towers, the far
// shores' blocks and the bridges, flipped about the water and drawn small
// into a texture from the viewer's own camera each frame. The river reads
// it where it is drawn, broken by its brush strokes. Windows come from
// each face's own metres, lit as the dusk deepens.
import {
  Box3,BufferAttribute,BufferGeometry,Color,DoubleSide,Mesh,Scene,ShaderMaterial,Sphere,Vector3,WebGLRenderTarget
} from 'three'
import {MIRROR} from './mirror-data.js'
import {SITES,TOWERS} from './shores-data.js'
import {STREET,WATER} from './kit.js'

const PALETTE = [0x874c44,0xbb876b,0xc8b8a0,0x56708a,0x6c6478,0x9a6a58,0x3f4f6a].map(c => new Color(c))

// How far a silhouette can stand from the camera and still leave ink in
// the water: the vertex shader's presence fades to exactly nothing here
// (and the river's own ink strength fades out by the same distance,
// river.js). Past it a silhouette is drawn only to be multiplied by
// zero, so the chunks below are culled there instead.
export const MIRROR_REACH = 1570
// The silhouettes are cut into square cells of this many metres for
// that culling. The whole island's are 65,950 vertices and 52,760
// triangles before the bridges' far forms, spread over some 23 km; from
// any one place only the few thousand within reach can show (about
// 5,500 vertices on the island's centreline at this cell size, before
// the frustum takes its share), and the rest was vertex and fragment
// work spent on alpha zero every frame.
const CELL = 1000

// The silhouettes, gathered into buckets: one bucket for the whole
// island (cell 0, silhouettes()), or one a cell (silhouetteChunks()).
// A box goes to the cell its centre stands in, a bridge triangle to
// the cell of its middle; either way the bucket's bounds cover every
// vertex in it, which is what makes the culling exact.
function build({boxes,sites,towers,extra},cell) {
  const buckets = new Map()
  const bucketAt = (x,z) => {
    const key = cell ? Math.floor(x/cell)+','+Math.floor(z/cell) : ''
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {xyz:[],face:[],dye:[],index:[],n:0,at:new Map(),
        lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]}
      buckets.set(key,bucket)
    }
    return bucket
  }
  const grow = (bucket,x,y,z) => {
    if (x < bucket.lo[0]) bucket.lo[0] = x
    if (y < bucket.lo[1]) bucket.lo[1] = y
    if (z < bucket.lo[2]) bucket.lo[2] = z
    if (x > bucket.hi[0]) bucket.hi[0] = x
    if (y > bucket.hi[1]) bucket.hi[1] = y
    if (z > bucket.hi[2]) bucket.hi[2] = z
  }
  // Box sides (no roofs: from the water a mirrored roof is seldom seen).
  // Each vertex: x, y, z; and along-the-face metres and height for windows.
  // A box's sides share their corners, foot and head, but the first: it is
  // met again at the end of the run, so ten vertices a box draw its four
  // faces, as twenty-four did when each triangle had its own.
  const box = (x,z,w,d,yaw,base,top,seed,tall) => {
    const bucket = bucketAt(x,z)
    const {xyz,face,dye,index} = bucket
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const P = (u,v) => [x+u*c+v*s,z-u*s+v*c]
    const ring = [P(-w/2,-d/2),P(w/2,-d/2),P(w/2,d/2),P(-w/2,d/2)]
    const col = PALETTE[Math.floor((seed*.618034%1)*(tall ? 7 : 6)) % 7]
    const tint = [col.r*255,col.g*255,col.b*255,(seed*97)%255]
    let run = 0
    // Each corner along the run, its foot and its head.
    for (let i = 0; i <= 4; i++) {
      const [ax,az] = ring[i%4]
      xyz.push(ax,base,az,ax,top,az)
      face.push(run,0,run,top-base)
      dye.push(...tint,...tint)
      grow(bucket,ax,base,az); grow(bucket,ax,top,az)
      if (i < 4) {
        const [bx,bz] = ring[(i+1)%4]
        run += Math.hypot(bx-ax,bz-az)
        const a = bucket.n+2*i
        index.push(a,a+2,a+3,a,a+3,a+1)
      }
    }
    bucket.n += 10
  }
  for (let i = 0; i < boxes.length; i += 6) {
    const [x,z,w,d,yaw,h] = boxes.slice(i,i+6)
    box(x,z,w,d,yaw/100,WATER,STREET+h,i/6+1,h > 100)
  }
  for (let i = 0; i < sites.length; i += 6) {
    const [x,z,w,d,yaw,h] = sites.slice(i,i+6)
    if (h < 14) continue
    box(x,z,w,d,yaw/100,WATER,STREET+h,i/6+7001,h > 100)
  }
  for (let i = 0; i < towers.length; i += 4) {
    const [x,z,h,w] = towers.slice(i,i+4)
    box(x,z,w,w*1.15,.15,WATER,STREET+h,i/4+9001,true)
  }
  // Other geometry (the bridges' far forms): plain pigment, no windows,
  // each vertex once a bucket, in the order its triangles first use it.
  // A vertex two cells' triangles share is held by both.
  extra.forEach((g,at) => {
    const p = g.attributes.position, col = g.attributes.color
    const index = g.index.array
    for (let i = 0; i < index.length; i += 3) {
      const ks = [index[i],index[i+1],index[i+2]]
      const bucket = bucketAt(
        (p.getX(ks[0])+p.getX(ks[1])+p.getX(ks[2]))/3,
        (p.getZ(ks[0])+p.getZ(ks[1])+p.getZ(ks[2]))/3)
      for (const k of ks) {
        const held = at+':'+k
        if (!bucket.at.has(held)) {
          bucket.at.set(held,bucket.n++)
          bucket.xyz.push(p.getX(k),p.getY(k),p.getZ(k)); bucket.face.push(0,-1)
          bucket.dye.push(col.getX(k)*255,col.getY(k)*255,col.getZ(k)*255,0)
          grow(bucket,p.getX(k),p.getY(k),p.getZ(k))
        }
        bucket.index.push(bucket.at.get(held))
      }
    }
  })
  return [...buckets.values()]
}

function geometry(bucket) {
  const g = new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array(bucket.xyz),3))
  g.setAttribute('face',new BufferAttribute(new Float32Array(bucket.face),2))
  g.setAttribute('dye',new BufferAttribute(new Uint8Array(bucket.dye),4,true))
  g.setIndex(new BufferAttribute(bucket.n > 65535 ? new Uint32Array(bucket.index) : new Uint16Array(bucket.index),1))
  return g
}

export function silhouettes({boxes = MIRROR,sites = SITES,towers = TOWERS,extra = []} = {}) {
  return geometry(build({boxes,sites,towers,extra},0)[0])
}

// The silhouettes as drawable chunks, each with the ground centre and
// radius its bounds cover: a chunk is drawn only where some vertex of
// it could stand within MIRROR_REACH of the camera (chunkDrawn), which
// is everywhere its presence could be above zero. The geometry's own
// bounds are the flipped ones, about the water, since that is where
// the shader puts the vertices the frustum is asked about.
export function silhouetteChunks({boxes = MIRROR,sites = SITES,towers = TOWERS,extra = [],cell = CELL} = {}) {
  return build({boxes,sites,towers,extra},cell).filter(bucket => bucket.n).map(bucket => {
    const g = geometry(bucket)
    // A hair past the gathered bounds: the vertices are held as
    // Float32, and one rounded outward must still lie inside.
    const lo = bucket.lo.map(v => v-.01), hi = bucket.hi.map(v => v+.01)
    g.boundingBox = new Box3(
      new Vector3(lo[0],2*WATER-hi[1],lo[2]),
      new Vector3(hi[0],2*WATER-lo[1],hi[2]))
    g.boundingSphere = new Sphere(
      new Vector3((lo[0]+hi[0])/2,2*WATER-(lo[1]+hi[1])/2,(lo[2]+hi[2])/2),
      Math.hypot(hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2])/2)
    return {geometry:g,
      centre:[(lo[0]+hi[0])/2,(lo[2]+hi[2])/2],
      radius:Math.hypot(hi[0]-lo[0],hi[2]-lo[2])/2}
  })
}

export const chunkDrawn = (chunk,x,z) =>
  Math.hypot(chunk.centre[0]-x,chunk.centre[1]-z) <= MIRROR_REACH+chunk.radius

const vertexShader = /* glsl */`
attribute vec2 face;
attribute vec4 dye;
varying vec2 wall;
varying vec4 tint;
varying float over, presence;
void main() {
  vec3 p = position;
  over = p.y-(${WATER.toFixed(2)});
  // As the old river reflects only its quays and boats: what stands within
  // about a kilometre and a half (world/river/reflection.js).
  presence = 1.-smoothstep(685.,${MIRROR_REACH.toFixed(1)},distance(p,cameraPosition));
  wall = face;
  tint = dye;
  p.y -= 2.*over;
  gl_Position = projectionMatrix*viewMatrix*vec4(p,1.);
}
`

const fragmentShader = /* glsl */`
uniform float night;
varying vec2 wall;
varying vec4 tint;
varying float over, presence;
float hash(vec2 p) { return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main() {
  if (over < 0.) discard;
  vec3 ambient = mix(vec3(.76,.68,.91),vec3(.32,.34,.59),night);
  vec3 c = tint.rgb*ambient;
  // The old river mirrors only its quays, cranes and boats, thin and
  // cool: a building here is a faint cool ghost with its lit windows, a
  // bridge keeps its pigment.
  float keep = 1.;
  if (wall.y >= 0.) {
    keep = .4;
    c = mix(c,vec3(dot(c,vec3(.3,.55,.15)))*vec3(.78,.86,1.2),.5);
    vec2 cell = floor(wall/vec2(3.3,3.7)+tint.a*31.);
    vec2 in_ = fract(wall/vec2(3.3,3.7));
    float pane = step(.18,in_.x)*step(in_.x,.82)*step(.25,in_.y)*step(in_.y,.8);
    float lit = step(.62-.22*night,hash(cell));
    vec3 room = hash(cell+.5) < .75 ? vec3(1.,.72,.42) : vec3(.95,.82,1.);
    c = mix(c,c*.6,pane*.5);
    c += room*pane*lit*(.35+.9*night);
  }
  gl_FragColor = vec4(.5*c*keep,keep)*presence;
}
`

// Returns the mirror texture, or null where nothing can render to one.
export function mirror(ctx,{extra = []} = {}) {
  const renderer = ctx.renderer
  if (!renderer?.setRenderTarget) return null
  const size = ctx.low ? 256 : 448
  const target = new WebGLRenderTarget(size,Math.round(size*9/16))
  target.texture.name = 'Island rivers · mirror'
  const scene = new Scene()
  const material = new ShaderMaterial({side:DoubleSide,vertexShader,fragmentShader,uniforms:{night:ctx.u.night}})
  // Only the chunks within reach of the camera draw (chunkDrawn), and
  // of those only the ones in the frustum: their bounds are already
  // flipped, so the renderer's own culling asks about the right place.
  const chunks = silhouetteChunks({extra}).map(chunk => {
    const mesh = new Mesh(chunk.geometry,material)
    mesh.name = 'Island rivers · mirrored silhouettes'
    scene.add(mesh)
    return {...chunk,mesh}
  })
  const background = new Color()
  ctx.tick((t,dt,camera) => {
    // Above the island the water is too far to read a reflection in,
    // and below it (the subway, a cellar) the surface is back-facing
    // and no pixel of it is drawn to read the texture either.
    if (!camera || camera.position.y > 900 || camera.position.y < WATER) return
    const {x,z} = camera.position
    for (const chunk of chunks) {
      const drawn = chunkDrawn(chunk,x,z)
      if (chunk.mesh.visible !== drawn) chunk.mesh.visible = drawn
    }
    const active = renderer.getRenderTarget(), alpha = renderer.getClearAlpha()
    renderer.getClearColor(background)
    try {
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x000000,0)
      renderer.clear()
      renderer.render(scene,camera)
    } finally {
      renderer.setRenderTarget(active)
      renderer.setClearColor(background,alpha)
    }
  })
  return target.texture
}

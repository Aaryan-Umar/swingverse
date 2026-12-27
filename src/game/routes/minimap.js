// A small map of the course in the top left corner during a race, and of
// the city alone in free roam, with no marks of the race on it. It turns
// with the camera, so the next checkpoint sits left or right of where you
// are looking, as the stick steers. A checkpoint beyond the edge waits on
// the rim, never hidden behind the player's marker. The other players in
// the city are small pale dots, under the checkpoints and the marker. A 2D
// canvas, redrawn a dozen times a second; nothing is allocated per redraw.
import { mapPlaces, getWaypoint } from '../../map-places.js'

const paper = '#ffedcf', ink = '#201b34', cool = '#47d8c7'
const ground = '#2e2c3a', river = '#26548c', arrow = '#ff7a4a'
// The roofs, in bands of height above the street: low and dusky, the
// towers warm, the tallest gold.
const tiers = [30,80,150,250]
const roofs = ['#5c5678','#8070a8','#b082be','#e896aa','#ffce78']
// The same colours on the big map (atlas.js), so it reads as this map grown.
export const colours = {paper,ink,cool,ground,river,arrow,roofs}
const reach = 420
// Metres to a pixel of the plan of the city drawn under the map.
const plan = 2
// Most other players dotted on the map: as many as a page ever holds.
const crowd = 320
// The street, in metres: heights on the map count from here.
const street = -19.2

// Which band of the roofs a height above the street falls in.
export function band(height) {
  let i = 0
  while (i < tiers.length && height >= tiers[i]) i++
  return i
}

// The buildings' footprints, taken once from the collision shapes while the
// city still holds them: x, z, half width, half depth, the turn of each and
// its height above the street, lowest first, so a tower is painted over
// the podium it stands on.
export function footprints(shapes=[]) {
  const out = []
  for (const s of shapes) {
    if (s.player === false || s.dynamic || s.vx || s.vz) continue
    const h = s.h || 0, top = (s.y || 0)+h/2
    const w = s.w ?? 2*(s.r||0), d = s.d ?? 2*(s.r||0)
    // Solid blocks that stand up out of the street, not props, decks or trim.
    if (h < 6 || top < -12 || w*d < 60 || /^(trim|prop|sign|pier|rail|bridge|awning|canopy|pole|spar|ship)$/.test(s.tag||'')) continue
    out.push([s.x,s.z,w/2,d/2,s.yaw||0,top-street])
  }
  out.sort((a,b)=>a[5]-b[5])
  return new Float32Array(out.flat())
}

// Paint the water and the footprints once onto a canvas in world units,
// x across and z down. Flat colour and no outlines: at the map's size the
// bands read as the shape of the city.
function paint(blocks,water) {
  if (!blocks?.length || typeof document === 'undefined') return null
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < blocks.length; i += 6) {
    const r = Math.hypot(blocks[i+2],blocks[i+3])
    x0 = Math.min(x0,blocks[i]-r); x1 = Math.max(x1,blocks[i]+r)
    z0 = Math.min(z0,blocks[i+1]-r); z1 = Math.max(z1,blocks[i+1]+r)
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil((x1-x0)/plan)+2
  canvas.height = Math.ceil((z1-z0)/plan)+2
  const c = canvas.getContext('2d')
  if (!c) return null
  // The water, asked of the world itself in runs along each row of cells.
  if (water) {
    const cell = 2
    c.fillStyle = river
    for (let y = 0; y < canvas.height; y += cell) {
      const z = z0+(y+cell/2-1)*plan
      let from = -1
      for (let x = 0; x <= canvas.width; x += cell) {
        const wet = x < canvas.width && water(x0+(x+cell/2-1)*plan,z)
        if (wet && from < 0) from = x
        else if (!wet && from >= 0) { c.fillRect(from,y,x-from,cell); from = -1 }
      }
    }
  }
  for (let i = 0; i < blocks.length; i += 6) {
    const [x,z,w,d,yaw,height] = blocks.subarray(i,i+6)
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    c.fillStyle = roofs[band(height)]
    // Local +Z turns towards +X with positive yaw.
    c.setTransform(cos,-sin,sin,cos,(x-x0)/plan+1,(z-z0)/plan+1)
    c.fillRect(-w/plan,-d/plan,2*w/plan,2*d/plan)
  }
  return {canvas,x0:x0-plan,z0:z0-plan}
}

// `north`: the city's north as a direction on the ground, [x, z].
export function minimap(parent,blocks,water,north=[0,1]) {
  let city = null, painted = false
  const canvas = document.createElement('canvas')
  canvas.className = 'map'
  canvas.setAttribute('aria-hidden','true')
  parent.append(canvas)
  const c = canvas.getContext('2d')
  let size = 0, scale = 1, last = -1, kept = true

  function fit() {
    const css = canvas.clientWidth
    const ratio = Math.min(2,devicePixelRatio||1)
    if (!css || Math.round(css*ratio) === size) return
    size = Math.round(css*ratio)
    canvas.width = canvas.height = size
    scale = ratio
  }

  // Where the others are, x and z of each, read anew at each redraw.
  const spots = new Float32Array(crowd*2)

  // Without marks, only the plan, the player and north: no checkpoints.
  // `others`, if any, is the crowd: `spots(into)` writes x and z of every
  // other player into the array and returns how many (crowd/index.js).
  function draw(run,camera,now,marks=true,others=null) {
    // A dozen times a second, and at once when the marks come or go.
    if (now-last < .08 && now >= last && marks === kept) return
    last = now
    kept = marks
    fit()
    if (!size) return
    const {course,mark,state} = run
    const e = camera.matrixWorld.elements
    // Forward on the ground, from the camera's own axes.
    let fx = -e[8], fz = -e[10]
    const fl = Math.hypot(fx,fz) || 1
    fx /= fl; fz /= fl
    const p = run.motor?.position || camera.position
    const r = size/2, edge = r-5*scale, k = edge/reach
    // Ground offsets to the canvas: forward is up, right is right.
    const sx = (x,z)=>r+((x-p.x)*-fz+(z-p.z)*fx)*k
    const sy = (x,z)=>r-((x-p.x)*fx+(z-p.z)*fz)*k
    c.clearRect(0,0,size,size)
    c.save()
    c.beginPath()
    c.arc(r,r,r-1.5*scale,0,2*Math.PI)
    c.fillStyle = ground
    c.fill()
    if (!painted) { painted = true; city = paint(blocks,water) }
    if (city) {
      // The plan under the map, turned with the view: world to canvas is
      // the same turn and scale as the dots below.
      c.save()
      c.clip()
      const m = k*plan, ox = city.x0-p.x, oz = city.z0-p.z
      c.setTransform(-fz*m,-fx*m,fx*m,-fz*m,r+k*(-fz*ox+fx*oz),r-k*(fx*ox+fz*oz))
      c.drawImage(city.canvas,0,0)
      c.restore()
    }
    c.lineWidth = 2*scale
    c.strokeStyle = ink
    c.stroke()
    c.restore()
    // Everyone else in the city within the map's reach: one path of small
    // dots, pale with a dark ring, where the player's own marker is a
    // large orange arrow. A dot is the same share of a small map as of a
    // large one, so a full street does not run together on a phone.
    const n = others ? others.spots(spots) : 0
    if (n) {
      const dot = Math.min(2*scale,Math.max(1.3*scale,size/62)), far = edge-dot-scale
      let any = false
      c.beginPath()
      for (let i=0;i<n;i++) {
        const x = sx(spots[i*2],spots[i*2+1]), y = sy(spots[i*2],spots[i*2+1])
        if ((x-r)*(x-r)+(y-r)*(y-r) > far*far) continue
        c.moveTo(x+dot,y)
        c.arc(x,y,dot,0,2*Math.PI)
        any = true
      }
      if (any) {
        c.lineWidth = .75*dot
        c.strokeStyle = ink
        c.stroke()
        c.fillStyle = paper
        c.fill()
      }
    }
    // The checkpoint to reach, bright, and once one is passed the one after
    // it, small and faint. Held on the rim when far. No line of the course.
    if (marks && state !== 'idle') for (let j=mark>0?1:0;j>=0;j--) {
      const ring = course[mark+j]
      if (!ring) continue
      const dot = j ? 3 : 5.5
      let x = sx(ring.x,ring.z)-r, y = sy(ring.x,ring.z)-r
      const d = Math.hypot(x,y), out = d > edge-dot*scale
      if (out) { x *= (edge-dot*scale)/d; y *= (edge-dot*scale)/d }
      c.globalAlpha = j ? .45 : 1
      c.beginPath()
      if (out) {
        // A wedge pointing on, out past the rim.
        const a = Math.atan2(y,x), w = dot*1.5*scale
        c.moveTo(r+x+Math.cos(a)*w,r+y+Math.sin(a)*w)
        c.lineTo(r+x+Math.cos(a+2.3)*w,r+y+Math.sin(a+2.3)*w)
        c.lineTo(r+x+Math.cos(a-2.3)*w,r+y+Math.sin(a-2.3)*w)
        c.closePath()
      } else c.arc(r+x,r+y,Math.max(dot,ring.r*k/scale)*scale,0,2*Math.PI)
      c.fillStyle = cool
      c.fill()
      // A dark ring keeps it apart from the gold towers and the water.
      c.globalAlpha = j ? .8 : 1
      c.lineWidth = 2*scale
      c.strokeStyle = ink
      c.stroke()
      c.globalAlpha = 1
    }
    // Explorable buildings (amber diamonds), subway entrances
    // (green discs) and helicopters (cyan H discs, republished on
    // a throttle as they move) from the expansion registry, held
    // on the rim when beyond reach so they always point the way.
    for (const place of marks ? [] : mapPlaces()) {
      if (place.kind === 'exit' || place.kind === 'landmark') continue
      let x = sx(place.x,place.z)-r, y = sy(place.x,place.z)-r
      const d = Math.hypot(x,y), rim = edge-6*scale
      // Backpacks/photo spots only show inside the map's reach: held
      // on the rim, two dozen of them would ring the whole map.
      const collectible = place.kind === 'backpack' || place.kind === 'photo'
      if (collectible && d > rim) continue
      if (d > rim) { x *= rim/d; y *= rim/d }
      const crime = place.kind === 'crime'
      const heli = place.kind === 'helicopter'
      const s2 = (place.kind === 'subway' ? 4.6 : crime ? 5.4+Math.sin(now*6)*.8
        : heli ? 5.2 : collectible ? 4.2 : 4)*scale
      c.beginPath()
      if (place.kind === 'subway' || crime || heli || collectible) c.arc(r+x,r+y,s2,0,2*Math.PI)
      else {
        c.moveTo(r+x,r+y-s2); c.lineTo(r+x+s2,r+y)
        c.lineTo(r+x,r+y+s2); c.lineTo(r+x-s2,r+y); c.closePath()
      }
      c.fillStyle = place.kind === 'subway' ? '#2fbf71' : crime ? '#ff2a3c'
        : heli ? '#38e1ff'
        : place.kind === 'backpack' ? '#ffc24d'
        : place.kind === 'photo' ? '#7fd4ff' : '#ffb03a'
      c.fill()
      c.lineWidth = 1.6*scale
      c.strokeStyle = ink
      c.stroke()
      if (place.kind === 'subway' || crime || heli || collectible) {
        c.font = `800 ${7*scale}px Barlow,sans-serif`
        c.textAlign = 'center'; c.textBaseline = 'middle'
        c.fillStyle = crime ? '#fff' : heli ? ink : '#06281a'
        c.fillText(crime ? '!' : heli ? 'H' : place.kind === 'backpack' ? 'B'
          : place.kind === 'photo' ? '◉' : 'M',r+x,r+y+.5*scale)
      }
    }
    // The picked waypoint (free roam only, as its HUD guide is): a
    // steady sun ring over its own place marker, held on the rim when
    // beyond reach like the places above, so the pick stays findable
    // on the corner map after the big map closes. The atlas pin is
    // the same sun colour.
    const wp = marks ? null : getWaypoint()
    if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.z)) {
      let x = sx(wp.x,wp.z)-r, y = sy(wp.x,wp.z)-r
      const d = Math.hypot(x,y), rim = edge-7*scale
      if (d > rim) { x *= rim/d; y *= rim/d }
      c.beginPath()
      c.arc(r+x,r+y,6*scale,0,2*Math.PI)
      c.lineWidth = 2.2*scale
      c.strokeStyle = '#ffbd75'
      c.stroke()
      c.beginPath()
      c.arc(r+x,r+y,2.2*scale,0,2*Math.PI)
      c.fillStyle = '#ffbd75'
      c.fill()
      c.lineWidth = 1.2*scale
      c.strokeStyle = ink
      c.stroke()
    }
    // You, always pointing up.
    const s = 6*scale
    c.beginPath()
    c.moveTo(r,r-s*1.3)
    c.lineTo(r+s*.85,r+s)
    c.lineTo(r,r+s*.45)
    c.lineTo(r-s*.85,r+s)
    c.closePath()
    c.fillStyle = arrow
    c.fill()
    c.lineJoin = 'round'
    c.lineWidth = 2*scale
    c.strokeStyle = ink
    c.stroke()
    // North, on the rim.
    const ax = p.x+north[0], az = p.z+north[1]
    const nx = sx(ax,az)-r, ny = sy(ax,az)-r, nl = Math.hypot(nx,ny) || 1
    c.font = `800 ${9*scale}px Barlow,sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineWidth = 3*scale
    c.strokeStyle = ink
    c.strokeText('N',r+nx/nl*(edge-3*scale),r+ny/nl*(edge-3*scale))
    c.fillStyle = paper
    c.fillText('N',r+nx/nl*(edge-3*scale),r+ny/nl*(edge-3*scale))
  }
  return {draw,canvas}
}

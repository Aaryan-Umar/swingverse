// The big map's arithmetic, kept apart from the page so it can be tested:
// where a point on the ground falls on the map, north up, how the map pans
// and zooms, and which names fit at a view.
//
// A view: the ground point at the map's middle (x, z), its scale (s, CSS
// pixels to a metre), the map's size in CSS pixels (width, height) and the
// city's north, a direction on the ground ([x, z], of length one).

// North is up and east to its right, as a map is read from above: east is
// north turned a quarter to the right on the ground, (-north.z, north.x).
export function project(v,x,z) {
  const [nx,nz] = v.north, dx = x-v.x, dz = z-v.z
  return [v.width/2+(dz*nx-dx*nz)*v.s,v.height/2-(dx*nx+dz*nz)*v.s]
}

export function unproject(v,px,py) {
  const [nx,nz] = v.north, u = (px-v.width/2)/v.s, w = (v.height/2-py)/v.s
  return [v.x-u*nz+w*nx,v.z+u*nx+w*nz]
}

// The same as a canvas transform from the ground to the map, in CSS pixels:
// setTransform(a, b, c, d, e, f) draws a point (x, z) at
// (a x + c z + e, b x + d z + f).
export function matrix(v) {
  const [nx,nz] = v.north, s = v.s
  return [-nz*s,-nx*s,nx*s,-nz*s,v.width/2+(v.x*nz-v.z*nx)*s,v.height/2+(v.x*nx+v.z*nz)*s]
}

// The ground a box [x0, z0, x1, z1] covers on the map, in metres: across
// it (east) and up it (north).
export function span([x0,z0,x1,z1],[nx,nz]) {
  const w = x1-x0, d = z1-z0
  return [w*Math.abs(nz)+d*Math.abs(nx),w*Math.abs(nx)+d*Math.abs(nz)]
}

// The scale that shows the whole box with `pad` CSS pixels round it.
export function fit(box,north,width,height,pad=12) {
  const [across,up] = span(box,north)
  return Math.max(1e-6,Math.min((width-2*pad)/Math.max(1,across),(height-2*pad)/Math.max(1,up)))
}

// A view kept in reach: its scale within the limits, and the city's box
// filling the map, or wholly on it along a way the map is wider than the
// box, so the map never pans off into nothing.
export function keep(v,box,[least,most]) {
  const s = Math.min(most,Math.max(least,v.s)), [nx,nz] = v.north
  // The box and the view's middle along the map's own axes, east (u) and north (w).
  const ends = [[box[0],box[1]],[box[2],box[1]],[box[0],box[3]],[box[2],box[3]]]
  const us = ends.map(([x,z]) => z*nx-x*nz), ws = ends.map(([x,z]) => x*nx+z*nz)
  const hold = (at,lo,hi,half) => Math.min(Math.max(lo+half,hi-half),Math.max(Math.min(lo+half,hi-half),at))
  const u = hold(v.z*nx-v.x*nz,Math.min(...us),Math.max(...us),v.width/2/s)
  const w = hold(v.x*nx+v.z*nz,Math.min(...ws),Math.max(...ws),v.height/2/s)
  return {...v,s,x:w*nx-u*nz,z:u*nx+w*nz}
}

// Zoomed by `factor` about a point on the map (px, py), which stays where
// it is, as under a wheel or between two fingers.
export function zoom(v,factor,px,py,limits) {
  const [x,z] = unproject(v,px,py)
  const s = Math.min(limits[1],Math.max(limits[0],v.s*factor))
  const next = {...v,s}
  const [qx,qz] = unproject(next,px,py)
  return {...next,x:v.x+x-qx,z:v.z+z-qz}
}

// Moved so the ground under the map's pixel (px, py) comes under (qx, qy).
export function pan(v,px,py,qx,qy) {
  const [ax,az] = unproject(v,px,py), [bx,bz] = unproject(v,qx,qy)
  return {...v,x:v.x+ax-bx,z:v.z+az-bz}
}

// A place's name: name, x, z, kind ('area', 'water', 'park' or 'sight') and
// rank (1 the most important), from a row [name, x, z, kind, rank].
export const named = rows => rows.map(([name,x,z,kind,rank]) => ({name,x,z,kind,rank}))

// From what scale (CSS pixels to a metre) each rank of name shows: the
// districts and the water always, the great sights and parks from 120
// pixels to the kilometre, the rest from 350. Each fades in over a third
// more zoom past its start.
export const ranks = [0,0,.12,.35]
// The districts give way once the map is down to the streets.
export const streets = [.9,1.5]

// Which names show at this view and where: each whose rank the scale
// reaches, whole on the map, and clear of every name placed before it, the
// lower ranks first and in their given order within a rank.
// `measure(label)` gives a name's [width, height] on the map in CSS pixels;
// `taken` holds boxes [left, top, right, bottom] names keep off, such as the
// buttons and the player, who stands at `player` [x, y], if given. A sight's
// name stands to the right of its dot, or to its left if the right is taken,
// and further off a dot the player stands on; any other is centred on its
// point, or moved just below or above it off a kept box.
export function place(labels,v,measure,{taken=[],pad=4,player=null}={}) {
  const out = [], boxes = taken.slice()
  const order = labels.map((label,i) => [label,i]).sort((a,b) => (a[0].rank-b[0].rank) || (a[1]-b[1]))
  for (const [label] of order) {
    const from = ranks[label.rank] ?? 0
    if (v.s < from) continue
    let fade = from ? Math.min(1,(v.s-from)/(from/3)) : 1
    if (label.kind === 'area') fade *= Math.min(1,Math.max(0,(streets[1]-v.s)/(streets[1]-streets[0])))
    if (fade <= 0) continue
    const [x,y] = project(v,label.x,label.z), [w,h] = measure(label)
    // A dot the player stands on is under the arrow: its name starts past it.
    const under = player && Math.hypot(x-player[0],y-player[1]) < 13
    const right = under ? Math.max(8,player[0]-x+20) : 8, left = under ? Math.max(8,x-player[0]+20) : 8
    const ways = label.kind === 'sight'
      ? [['right',0,[under ? x+right-3 : x-6,y-h/2,x+right+1+w,y+h/2],right],
        ['left',0,[x-left-1-w,y-h/2,under ? x-left+3 : x+6,y+h/2],left]]
      : [0,1,-1].map(d => ['centre',d*(h+12),[x-w/2,y-h/2+d*(h+12),x+w/2,y+h/2+d*(h+12)],0])
    let way = null
    for (const at of ways) {
      const box = at[2]
      if (box[0] < 0 || box[2] > v.width || box[1] < 0 || box[3] > v.height) continue
      const hit = boxes.findIndex(b => box[0]-pad < b[2] && box[2]+pad > b[0] && box[1]-pad < b[3] && box[3]+pad > b[1])
      if (hit === -1) { way = at; break }
      // Any other name steps aside for a kept box only, never for a name.
      if (label.kind !== 'sight' && hit >= taken.length) break
    }
    if (!way) continue
    const [side,dy,box,gap] = way
    boxes.push(box)
    out.push({label,x,y,box,fade,side,dy,gap})
  }
  return out
}

// A round length for the scale bar, in metres, about `pixels` long.
export function measureBar(s,pixels=90) {
  const want = pixels/s
  const steps = [10,20,50,100,200,500,1000,2000,5000,10000]
  return steps.reduce((best,m) => Math.abs(Math.log(m/want)) < Math.abs(Math.log(best/want)) ? m : best)
}

// The key that opens and closes the big map, as KeyboardEvent.code has it
// (M is Music), and its letter as the game shows it.
export const MAP_KEY = 'KeyN'
export const mapKey = MAP_KEY.replace(/^Key/,'')

// The words on the map's button for going to the spot picked: during a
// run, that going ends it.
export const goWords = ending => ending ? 'End run & go here' : 'Go here'

// The line under the map on how to use it, for the device played with,
// and whether a pick goes anywhere (`roam`) and ends a run (`ending`).
export function howWords(roam,ending,kind) {
  if (!roam) return 'View only'
  const pick = ending ? 'a spot to end the run and go there' : 'a spot to go there'
  return kind === 'touch' ? 'Tap '+pick+' · drag · pinch to zoom' :
    kind === 'gamepad' ? 'Left stick pan · right stick zoom · A pick/go · X clear pin · LB/RB zoom · B/Y close' : 'Click '+pick+' · drag · scroll to zoom'
}

// What the map's key, a click or tap on the corner map, Y on a gamepad, or
// the map's Close does: close the map, back to play or to the page of the
// pause menu it was opened from (`from`: 'menu', its main page, or 'map',
// the Map page's View map); open it from play, which pauses the game, or
// from the menu's main page; or nothing, on the results card, the
// leaderboard or another page, in the moment between a finish and its
// card, or in a city with no map.
export function door({showing=false,from=null,paused=false,viewing=null,finished=false,able=true}) {
  if (showing) return {close:from === 'play' || !from ? 'play' : from}
  if (!able || finished || paused && viewing !== 'menu') return null
  return {open:paused ? 'menu' : 'play'}
}

// The city in squares this many metres wide.
export const CELL = 250

// The water as rectangles [x0, z0, x1, z1, ...]: runs along rows of
// `cell` metres, a run that repeats from the row before grown down into it.
export function runs(water,[x0,z0,x1,z1],cell) {
  if (!water) return new Float32Array()
  const out = [], cols = Math.ceil((x1-x0)/cell), rows = Math.ceil((z1-z0)/cell)
  let open = new Map()
  for (let j = 0; j < rows; j++) {
    const z = z0+j*cell, row = new Map()
    let from = -1
    for (let i = 0; i <= cols; i++) {
      const wet = i < cols && water(x0+(i+.5)*cell,z+cell/2)
      if (wet && from < 0) from = i
      else if (!wet && from >= 0) {
        const key = from+','+i, was = open.get(key)
        if (was) { was[3] = z+cell; row.set(key,was) }
        else { const r = [x0+from*cell,z,x0+i*cell,z+cell]; out.push(r); row.set(key,r) }
        from = -1
      }
    }
    open = row
  }
  return new Float32Array(out.flat())
}

// Water runs that reach the edge of the box they were sampled in, carried
// on past it a long way, as a river runs on past the city. Within a metre
// of the edge counts, for the runs' 32-bit corners.
export function onward(wet,[x0,z0,x1,z1],far=1e5) {
  return wet.map((n,i) => i%4 === 0 && n <= x0+1 ? x0-far : i%4 === 1 && n <= z0+1 ? z0-far :
    i%4 === 2 && n >= x1-1 ? x1+far : i%4 === 3 && n >= z1-1 ? z1+far : n)
}

// The buildings sorted into squares of CELL metres, for drawing those in
// sight, keeping their order (lowest first) within each: `order` lists them
// square by square, from `start[square]`.
export function squares(blocks,[x0,z0,x1,z1]) {
  const cols = Math.max(1,Math.ceil((x1-x0)/CELL)), rows = Math.max(1,Math.ceil((z1-z0)/CELL))
  const n = blocks.length/6, cellOf = new Int32Array(n), start = new Int32Array(cols*rows+1)
  for (let b = 0; b < n; b++) {
    const i = Math.min(cols-1,Math.max(0,Math.floor((blocks[b*6]-x0)/CELL)))
    const j = Math.min(rows-1,Math.max(0,Math.floor((blocks[b*6+1]-z0)/CELL)))
    cellOf[b] = j*cols+i
    start[cellOf[b]+1]++
  }
  for (let k = 1; k < start.length; k++) start[k] += start[k-1]
  const order = new Int32Array(n), fill = start.slice(0,-1)
  for (let b = 0; b < n; b++) order[fill[cellOf[b]]++] = b
  return {x0,z0,cols,rows,start,order,paths:[]}
}

// The big map: the corner map grown to fill the pause dialog, north up, to
// pan and zoom round the city with the names of its places. A click or tap
// on the corner map, its key (plot.js), Map in the pause menu or Y on a
// gamepad opens it over a still frame, as the leaderboard opens; the game
// waits until it closes (main.js). A spot picked on it, once confirmed, is
// where the player goes (travel.js): during a run, the run ends first.
//
// Nothing is made until it first opens: then the city's plan is painted
// once onto a canvas in metres, and each view draws that plan turned and
// scaled. Close in, where the plan would blur, the buildings in sight are
// drawn as outlines instead, a few hundred metres of the city at a time.
// It draws only while it is open and something changed.
import './atlas.css'
import { band, colours } from './minimap.js'
import { project, unproject, matrix, fit, keep, zoom, pan, named, place, ranks, measureBar, runs, onward, squares, CELL, mapKey, goWords, howWords } from './plot.js'
import { mapName, cityName } from '../../map.js'
import { mapPlaces, setWaypoint, isPickableMapPlace, mapPlaceLabelLines, MAP_PLACES_LEGEND } from '../../map-places.js'
import { createProgression } from '../../progression.js'
import { perf } from '../../perf.js'

const { paper, ink, cool, ground, river, arrow, roofs } = colours
const sun = '#ffbd75', green = '#3b5e55', deck = '#8d84ad', rail = '#6f6390'
// The names, one module for each city, fetched when its map first opens.
const lists = { manhattan:()=>import('./places/manhattan.js'), sunset:()=>import('./places/sunset.js') }
// Pixels of plan the city gets at most, and on the low graphics tier; the closest view.
const PLAN = 2.4e6, PLAN_LOW = 1.2e6, CLOSEST = 2
// The buildings drawn as outlines at most.
const OUTLINES = 6000
// How much of the city a map first shows round the player, at least.
const AROUND = 2600
// Milliseconds of work at a time while the plan is painted and its outlines made.
const SLICE = 8

const glyph = path => '<svg aria-hidden="true" viewBox="0 0 24 24">'+path+'</svg>'
const marks = {
  close:glyph('<path d="m4.6 2.4 7.6 7.3 7.4-7.5 2.2 2.3-7.4 7.4 7.4 7.6-2.4 2.1-7.4-7.3-7.5 7.4-2.3-2.4 7.6-7.3L2.4 4.8z"/>'),
  plus:glyph('<path d="m10.4 2.6 3.3-.2-.3 8.1 8.2.1-.1 3.2-8.1.2.2 8-3.3.1.1-8.1-8.1-.2.2-3.1 8 .1z"/>'),
  minus:glyph('<path d="m2.5 10.6 19-.4.1 3.2-19.2.3z"/>'),
  me:glyph('<path d="M12 1.6 20.6 21 12 16.4 3.3 21.4z"/>')
}

// How each kind of name is set: type, size by rank, colour, capitals and spacing.
const looks = {
  area:{face:"italic 800 {}px 'Barlow Condensed',sans-serif",size:[16,16,13.5,12.5],colour:paper,upper:true,spacing:1.5},
  water:{face:"italic 800 {}px 'Barlow Condensed',sans-serif",size:[15,15,13,12],colour:'#a6cdf6',upper:true,spacing:3},
  park:{face:"italic 800 {}px 'Barlow Condensed',sans-serif",size:[16,16,14,13],colour:'#b8e3a0'},
  line:{face:"italic 800 {}px 'Barlow Condensed',sans-serif",size:[12.5,12.5,12.5,12.5],colour:'#d6cbee',upper:true,spacing:1},
  sight:{face:"600 {}px Barlow,sans-serif",size:[14,14,13,12.5],colour:paper}
}

// `trip`, for going somewhere from the map (travel.js): `free()`, whether
// the player may be moved now; `ends()`, whether that ends a run;
// `aim(x, z)`, the spot a pick comes to, or null; `go(x, z)`, the move
// itself, once confirmed. `routes()`, the course
// raced now, when it is not the city's own.
export function atlas({ host, view, race, routes=()=>race, camera, motor, low=false, device=()=>'keyboard', trip=null }) {
  let made = null, sheet, canvas, c, how, from = null, bar, roam = false, pin = null, tap = null, padCursor = false
  let plan = null, preparing = null, v = null, limits = [1e-3,CLOSEST], box = null
  let frame = 0, size = [0,0,1], drawn = 0, list = [], ways = []
  const shown = new Map(), sides = new Map(), widths = new Map(), held = new Map()
  const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : {matches:false}

  // The card: the city's name and Close, the map with its buttons, and a line on how to use it.
  function build() {
    host.innerHTML = `
      <header>
        <h2 id="atlas-title"></h2>
        <button type="button" class="close" data-do="map" aria-label="Close the map" aria-keyshortcuts="${mapKey}">${marks.close}<span>Close</span><kbd>${mapKey}</kbd></button>
      </header>
      <div class="sheet" tabindex="0" role="application" aria-roledescription="map" aria-labelledby="atlas-title">
        <canvas aria-hidden="true"></canvas>
        <div class="zoom">
          <button type="button" data-zoom="in" aria-label="Zoom in" aria-keyshortcuts="+">${marks.plus}</button>
          <button type="button" data-zoom="out" aria-label="Zoom out" aria-keyshortcuts="-">${marks.minus}</button>
          <button type="button" data-zoom="me" aria-label="Back to you" aria-keyshortcuts="0">${marks.me}</button>
        </div>
        <div class="go" hidden>
          <button type="button" data-go="yes" aria-keyshortcuts="Enter">${marks.me}<span>${goWords(false)}</span></button>
          <button type="button" data-go="no" aria-label="Cancel">${marks.close}</button>
        </div>
      </div>
      <p class="how"></p>`
    host.querySelector('h2').textContent = cityName()
    sheet = host.querySelector('.sheet')
    canvas = sheet.querySelector('canvas')
    how = host.querySelector('.how')
    bar = sheet.querySelector('.go')
    c = canvas.getContext('2d')
    listen()
    if (typeof ResizeObserver === 'function') new ResizeObserver(ask).observe(sheet)
    made = true
  }

  // The city's plan, once: its outline, water, parks and buildings painted
  // onto a canvas in metres, with the buildings sorted into squares.
  async function prepare() {
    const began = perf.now()
    const chart = race.chart()
    perf.span('map footprints',began)
    const [names,shapes] = await Promise.all([
      lists[mapName]?.().catch(()=>null) ?? null,
      chart.land ? chart.land().catch(()=>null) : null
    ])
    const waited = perf.now()
    list = names ? named(names.places) : []
    ways = names?.ways ?? []
    const {blocks,north,water} = chart
    // The city: its buildings and, on the island, its shore. The map pans
    // as far as its named places too.
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    const grow = (x,z,r=0) => { x0 = Math.min(x0,x-r); x1 = Math.max(x1,x+r); z0 = Math.min(z0,z-r); z1 = Math.max(z1,z+r) }
    for (let i = 0; i < blocks.length; i += 6) grow(blocks[i],blocks[i+1],Math.hypot(blocks[i+2],blocks[i+3]))
    const land = shapes?.filter(s=>s.kind === 0).flatMap(s=>s.rings) ?? []
    const parks = shapes?.filter(s=>s.kind === 1) ?? []
    for (const r of land) for (let i = 0; i < r.length; i += 2) grow(r[i],r[i+1])
    if (x0 > x1) grow(0,0,1000)
    const city = [x0-120,z0-120,x1+120,z1+120]
    for (const p of list) grow(p.x,p.z,200)
    for (const w of ways) { grow(w[0],w[1]); grow(w[2],w[3]) }
    for (const ring of chart.course) grow(ring.x,ring.z,ring.r)
    box = [x0,z0,x1,z1]
    // The plan's resolution: as fine as two metres a pixel, within its pixels.
    const res = Math.max(2,Math.sqrt((city[2]-city[0])*(city[3]-city[1])/(low ? PLAN_LOW : PLAN)))
    const outline = new Path2D(), lawns = new Path2D()
    for (const r of land) ring(outline,r)
    for (const s of parks) for (const r of s.rings) ring(lawns,r)
    // Water asked of the world itself, in runs along rows of cells, when
    // there is no outline of the land to draw.
    const wet = land.length ? null : runs(water,city,Math.max(4,res*2))
    // Water that reaches the plan's edge runs on past it, as the river does.
    const far = wet && onward(wet,city)
    const base = land.length ? river : ground
    const grid = squares(blocks,city)
    const next = {north,blocks,res,city,base,outline,lawns,wet,far,grid,land:land.length > 0,canvas:null}
    next.canvas = await paint(next)
    plan = next
    perf.span('map built',waited)
    perf.span('map ready',began)
  }

  // The plan painted once, x across and z down, as the corner map paints its
  // own, a few milliseconds at a time so a phone stays free to answer.
  async function paint(p) {
    const [x0,z0,x1,z1] = p.city
    const out = document.createElement('canvas')
    out.width = Math.ceil((x1-x0)/p.res)
    out.height = Math.ceil((z1-z0)/p.res)
    const g = out.getContext('2d')
    g.setTransform(1/p.res,0,0,1/p.res,-x0/p.res,-z0/p.res)
    lay(g,p,1/p.res)
    const b = p.blocks
    let colour = -1, since = perf.now()
    for (let i = 0; i < b.length; i += 6) {
      if (i % 1200 === 0 && perf.now()-since > SLICE) {
        await new Promise(go=>setTimeout(go))
        since = perf.now()
      }
      const k = band(b[i+5])
      if (k !== colour) { colour = k; g.fillStyle = roofs[k] }
      const yaw = b[i+4]
      if (!yaw) g.fillRect(b[i]-b[i+2],b[i+1]-b[i+3],2*b[i+2],2*b[i+3])
      else {
        g.beginPath()
        corners(g,b,i)
        g.fill()
      }
    }
    return out
  }

  // The ground under the buildings: the land and its parks, or the water,
  // then the bridges and the lines. `scale`: pixels to a metre.
  function lay(g,p,scale) {
    const [x0,z0,x1,z1] = p.city
    if (p.land) {
      g.fillStyle = ground
      g.fill(p.outline,'evenodd')
      g.fillStyle = green
      g.fill(p.lawns,'evenodd')
    } else if (p.wet) {
      g.fillStyle = ground
      g.fillRect(x0,z0,x1-x0,z1-z0)
      g.fillStyle = river
      const w = p.wet
      for (let i = 0; i < w.length; i += 4) g.fillRect(w[i],w[i+1],w[i+2]-w[i],w[i+3]-w[i+1])
    }
    g.lineCap = 'butt'
    for (const [ax,az,bx,bz,width,kind] of ways) {
      g.beginPath()
      g.moveTo(ax,az)
      g.lineTo(bx,bz)
      if (kind === 'cable') {
        g.setLineDash([])
        g.lineWidth = Math.max(width,1.4/scale)
        g.strokeStyle = '#cfc4e6'
        g.stroke()
        continue
      }
      g.lineWidth = width+2.4/scale
      g.strokeStyle = ink
      g.stroke()
      g.lineWidth = width
      g.strokeStyle = kind === 'rail' ? rail : deck
      g.stroke()
    }
  }

  // A pointer to the map's own pixels, as a ground point under it.
  const local = e => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX-r.left,e.clientY-r.top]
  }

  function listen() {
    canvas.addEventListener('pointerdown',e=>{
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      try { canvas.setPointerCapture(e.pointerId) } catch {}
      held.set(e.pointerId,local(e))
      // One pointer down and up again, hardly moved, is a pick.
      tap = held.size === 1 ? {id:e.pointerId,at:local(e)} : null
      canvas.classList.add('dragging')
    })
    canvas.addEventListener('pointermove',e=>{
      const was = held.get(e.pointerId)
      if (!was || !v) return
      const now = local(e)
      if (tap && (tap.id !== e.pointerId || Math.hypot(now[0]-tap.at[0],now[1]-tap.at[1]) > 8)) tap = null
      if (held.size === 1) v = pan(v,...was,...now)
      else {
        // Two fingers: zoom by how far apart they come, about their middle,
        // and follow the middle as it moves.
        const other = [...held].find(([id])=>id !== e.pointerId)[1]
        const before = Math.hypot(was[0]-other[0],was[1]-other[1])
        const after = Math.hypot(now[0]-other[0],now[1]-other[1])
        const mid = [(was[0]+other[0])/2,(was[1]+other[1])/2], next = [(now[0]+other[0])/2,(now[1]+other[1])/2]
        if (before > 4) v = zoom(v,after/before,...mid,limits)
        v = pan(v,...mid,...next)
      }
      held.set(e.pointerId,now)
      v = keep(v,box,limits)
      ask()
    })
    const lift = e => {
      if (!held.has(e.pointerId)) return
      held.delete(e.pointerId)
      if (!held.size) canvas.classList.remove('dragging')
      if (e.type === 'pointerup' && tap?.id === e.pointerId && !held.size) pick(...local(e))
      if (tap?.id === e.pointerId) tap = null
    }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,lift)
    canvas.addEventListener('wheel',e=>{
      e.preventDefault()
      if (!v) return
      const pixels = e.deltaY*(e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size[1] : 1)
      // A pinch on a trackpad comes as a wheel with Ctrl held, in small steps.
      v = keep(zoom(v,Math.exp(-Math.max(-300,Math.min(300,pixels))*(e.ctrlKey ? .01 : .0022)),...local(e),limits),box,limits)
      ask()
    },{passive:false})
    canvas.addEventListener('dblclick',e=>{
      if (!v) return
      v = keep(zoom(v,2,...local(e),limits),box,limits)
      ask()
    })
    bar.addEventListener('click',e=>{
      const button = e.target.closest('[data-go]')
      if (!button) return
      if (button.dataset.go === 'yes') go()
      else drop()
    })
    sheet.addEventListener('click',e=>{
      const button = e.target.closest('[data-zoom]')
      if (!button || !v) return
      const go = button.dataset.zoom
      if (go === 'me') home(false)
      else v = keep(zoom(v,go === 'in' ? 1.6 : 1/1.6,size[0]/2,size[1]/2,limits),box,limits)
      ask()
    })
    // From the keyboard: + and - zoom, the arrows move, 0 comes back to you.
    host.addEventListener('keydown',e=>{
      if (!v || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('button') && e.key === 'Enter') return
      if (e.key === 'Enter' && pin) { e.preventDefault(); return go() }
      const step = Math.min(size[0],size[1])*.18
      const moves = {ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}
      if (e.key === '+' || e.key === '=') v = zoom(v,1.6,size[0]/2,size[1]/2,limits)
      else if (e.key === '-' || e.key === '_') v = zoom(v,1/1.6,size[0]/2,size[1]/2,limits)
      else if (e.key === '0') home(false)
      else if (moves[e.key]) v = pan(v,size[0]/2,size[1]/2,size[0]/2-moves[e.key][0],size[1]/2-moves[e.key][1])
      else return
      e.preventDefault()
      v = keep(v,box,limits)
      ask()
    })
  }

  // A spot picked: a pin on the nearest place on land, and Go here to go,
  // or during a run End run & go here. Nothing at all while the player may
  // not be moved.
  function pick(x,y) {
    if (!roam || !v || !trip) return
    // Picking a building/subway marker guides to it (HUD arrow +
    // distance in free roam) and pins its exact spot for Go here.
    // A helicopter marker is not pickable: it moves, so a pick
    // would guide to where the ship was (map-places.js).
    let best = null, bestDist = 22
    for (const place of mapPlaces()) {
      if (!isPickableMapPlace(place)) continue
      const [px,py] = project(v,place.x,place.z)
      const d = Math.hypot(px-x,py-y)
      if (d < bestDist) { bestDist = d; best = place }
    }
    if (best) {
      setWaypoint(best)
      pin = trip.aim(best.x,best.z) ?? [best.x,best.z]
    } else {
      setWaypoint(null)
      pin = trip.aim(...unproject(v,x,y))
    }
    bar.hidden = !pin
    if (pin) bar.querySelector('[data-go="yes"]').focus({preventScroll:true})
    ask()
  }
  function drop() {
    pin = null
    bar.hidden = true
    host.focus({preventScroll:true})
    ask()
  }
  function go() {
    const at = pin
    drop()
    // Asked again: the game may have moved on since the pin went down.
    if (at && trip?.free()) trip.go(...at)
  }

  // Back to the player: in the middle, at the scale the map had, or the first time
  // at one that shows the whole city, or a few kilometres round the player
  // in a city too long for that, close enough for the great sights' names;
  // never further out than that, so the player is in the middle.
  function home(fresh) {
    const width = sheet.clientWidth, height = sheet.clientHeight
    if (!width || !height || !plan) return
    reach(width,height)
    const p = motor.position
    const first = Math.max(limits[0]/.9,Math.min(width,height)/AROUND,ranks[2]*4/3)
    const s = fresh || !v ? first : Math.max(v.s,first)
    v = keep({x:p.x,z:p.z,s,width,height,north:plan.north},box,limits)
  }
  // From the whole city, a little smaller, to the streets close up.
  function reach(width,height) {
    const whole = fit(box,plan.north,width,height)
    limits = [whole*.9,Math.max(CLOSEST,whole)]
  }

  function ask() {
    if (!frame && made && !host.hidden) frame = requestAnimationFrame(tick)
  }
  function tick(now) {
    frame = 0
    if (host.hidden || !plan || !v) return
    const dt = drawn ? Math.min(.1,(now-drawn)/1000) : 1
    drawn = now
    if (draw(dt)) ask()
  }

  // Each frame the map changes: the plan, the course, the names and you.
  // Says whether a name is still fading.
  function draw(dt) {
    const width = sheet.clientWidth, height = sheet.clientHeight
    const ratio = Math.min(2,devicePixelRatio || 1)
    if (!width || !height) return false
    if (width !== size[0] || height !== size[1] || ratio !== size[2]) {
      size = [width,height,ratio]
      canvas.width = Math.round(width*ratio)
      canvas.height = Math.round(height*ratio)
      reach(width,height)
      v = keep({...v,width,height},box,limits)
    }
    const k = ratio, m = matrix(v)
    c.setTransform(k,0,0,k,0,0)
    c.fillStyle = plan.base
    c.fillRect(0,0,width,height)
    if (plan.far) {
      c.setTransform(k*m[0],k*m[1],k*m[2],k*m[3],k*m[4],k*m[5])
      c.fillStyle = river
      const w = plan.far
      for (let i = 0; i < w.length; i += 4) c.fillRect(w[i],w[i+1],w[i+2]-w[i],w[i+3]-w[i+1])
    }
    // Outlines once the plan's pixels would show, if there are few enough
    // and their paths are made: a few squares' each frame, the plan meanwhile.
    tracing = false
    const fine = v.s*plan.res*k > 2 && outlines() && traced()
    if (fine) {
      c.setTransform(k*m[0],k*m[1],k*m[2],k*m[3],k*m[4],k*m[5])
      lay(c,plan,v.s)
      buildings()
    } else {
      const [x0,z0] = plan.city, r = plan.res
      c.setTransform(k*m[0]*r,k*m[1]*r,k*m[2]*r,k*m[3]*r,k*(m[0]*x0+m[2]*z0+m[4]),k*(m[1]*x0+m[3]*z0+m[5]))
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = v.s*r < 1 ? 'medium' : 'low'
      c.drawImage(plan.canvas,0,0)
    }
    c.setTransform(k,0,0,k,0,0)
    // The race under the names, so every name reads whole.
    course()
    places()
    tracker()
    const fading = names(dt)
    marker()
    you()
    furniture()
    if (padCursor) {
      const [cx,cy] = [size[0]/2,size[1]/2]
      c.globalAlpha = 1; c.strokeStyle = sun; c.lineWidth = 2.4
      c.beginPath(); c.arc(cx,cy,13,0,2*Math.PI); c.stroke()
      c.beginPath()
      c.moveTo(cx-20,cy); c.lineTo(cx-6,cy); c.moveTo(cx+6,cy); c.lineTo(cx+20,cy)
      c.moveTo(cx,cy-20); c.lineTo(cx,cy-6); c.moveTo(cx,cy+6); c.lineTo(cx,cy+20)
      c.stroke()
    }
    return fading || tracing
  }

  // Whether the buildings in sight are few enough to draw as outlines.
  let sight = null
  function outlines() {
    const g = plan.grid
    const ends = [[0,0],[size[0],0],[0,size[1]],[size[0],size[1]]].map(([x,y])=>unproject(v,x,y))
    const xs = ends.map(p=>p[0]), zs = ends.map(p=>p[1])
    // A square further each way, for the buildings that reach over its edge.
    const i0 = Math.max(0,Math.floor((Math.min(...xs)-g.x0)/CELL)-1), i1 = Math.min(g.cols-1,Math.floor((Math.max(...xs)-g.x0)/CELL)+1)
    const j0 = Math.max(0,Math.floor((Math.min(...zs)-g.z0)/CELL)-1), j1 = Math.min(g.rows-1,Math.floor((Math.max(...zs)-g.z0)/CELL)+1)
    let count = 0
    const cells = []
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cell = j*g.cols+i, n = g.start[cell+1]-g.start[cell]
      if (n) { cells.push(cell); count += n }
    }
    sight = cells
    return count <= OUTLINES
  }

  // Whether every square in sight has its paths, making those it can in a
  // slice of this frame.
  let tracing = false
  function traced() {
    const g = plan.grid, since = perf.now()
    for (const cell of sight) {
      if (g.paths[cell]) continue
      if (perf.now()-since > SLICE) return !(tracing = true)
      g.paths[cell] = outlinesOf(g,cell)
    }
    return true
  }

  // The buildings in sight as outlines, lowest band first, each square's
  // made once into one path for each band.
  function buildings() {
    const g = plan.grid
    for (let k = 0; k < roofs.length; k++) {
      c.fillStyle = roofs[k]
      for (const cell of sight) {
        const paths = g.paths[cell] ??= outlinesOf(g,cell)
        if (paths[k]) c.fill(paths[k])
      }
    }
  }
  function outlinesOf(g,cell) {
    const b = plan.blocks, paths = []
    for (let n = g.start[cell]; n < g.start[cell+1]; n++) {
      const i = g.order[n]*6, k = band(b[i+5])
      const path = paths[k] ??= new Path2D()
      if (!b[i+4]) path.rect(b[i]-b[i+2],b[i+1]-b[i+3],2*b[i+2],2*b[i+3])
      else corners(path,b,i)
    }
    return paths
  }

  // The names: those that fit fade in, those that no longer fit fade out.
  function names(dt) {
    // Clear of the north badge, the buttons, the scale bar and the player.
    const taken = [[0,0,46,46],[size[0]-58,size[1]-170,size[0],size[1]],[0,size[1]-40,150,size[1]]]
    const [px,py] = project(v,motor.position.x,motor.position.z)
    taken.push([px-13,py-13,px+13,py+13])
    const placed = place(list,v,measure,{taken,player:[px,py]})
    const speed = calm.matches ? Infinity : 5
    let fading = false
    const now = new Map(placed.map(p=>[p.label,p]))
    for (const label of new Set([...shown.keys(),...now.keys()])) {
      const at = now.get(label), want = at ? at.fade : 0
      let alpha = shown.get(label) ?? 0
      alpha = alpha < want ? Math.min(want,alpha+dt*speed) : Math.max(want,alpha-dt*speed)
      if (Math.abs(alpha-want) > 1e-3) fading = true
      if (alpha <= 0) { shown.delete(label); continue }
      shown.set(label,alpha)
      // One fading out stays on the side it last stood.
      if (at) sides.set(label,at)
      const [x,y] = at ? [at.x,at.y] : project(v,label.x,label.z), {side,dy = 0,gap = 8} = sides.get(label) ?? {}
      lettering(label,x,y+dy,alpha,side,gap)
    }
    c.globalAlpha = 1
    return fading
  }
  const lines = label => {
    const look = looks[label.kind] ?? looks.sight
    return (look.upper ? label.name.toUpperCase() : label.name).split('\n')
  }
  function setType(label) {
    const look = looks[label.kind] ?? looks.sight
    const px = look.size[label.rank] ?? look.size[3]
    c.font = look.face.replace('{}',px)
    if ('letterSpacing' in c) c.letterSpacing = (look.spacing ?? 0)+'px'
    return {look,px}
  }
  function measure(label) {
    let w = widths.get(label)
    const {px} = setType(label)
    if (w === undefined) {
      w = Math.max(...lines(label).map(t=>c.measureText(t).width))
      widths.set(label,w)
    }
    return [w,px*1.05*lines(label).length]
  }
  function lettering(label,x,y,alpha,side,gap) {
    const {look,px} = setType(label)
    const text = lines(label), sight = label.kind === 'sight'
    c.globalAlpha = alpha
    if (sight) {
      c.beginPath()
      c.arc(x,y,3.6,0,2*Math.PI)
      c.fillStyle = sun
      c.fill()
      c.lineWidth = 2
      c.strokeStyle = ink
      c.stroke()
    }
    const left = sight && side === 'left'
    c.textAlign = sight ? left ? 'right' : 'left' : 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.lineWidth = 3.6
    c.strokeStyle = ink
    c.fillStyle = look.colour
    const lead = px*1.05, top = y-lead*(text.length-1)/2
    text.forEach((t,i)=>{
      const tx = sight ? left ? x-gap : x+gap : x, ty = top+i*lead
      c.strokeText(t,tx,ty)
      c.fillText(t,tx,ty)
    })
  }

  // The race's way: a dashed line from the start through every checkpoint,
  // the next one bright, those passed faint. Faint all over in free roam.
  function course() {
    const now = routes(), {course:rings,start} = now.way ?? race.chart()
    const racing = now.state === 'ready' || now.state === 'run'
    const points = [project(v,start.x,start.z),...rings.map(r=>project(v,r.x,r.z))]
    c.globalAlpha = racing ? 1 : .55
    c.beginPath()
    points.forEach(([x,y],i)=>i ? c.lineTo(x,y) : c.moveTo(x,y))
    c.lineJoin = 'round'
    c.lineWidth = 4.5
    c.strokeStyle = ink
    c.stroke()
    c.setLineDash([7,6])
    c.lineWidth = 2
    c.strokeStyle = paper
    c.stroke()
    c.setLineDash([])
    const next = racing ? now.mark : -1
    // The start, a diamond of sunlight.
    const [sx,sy] = points[0]
    c.beginPath()
    c.moveTo(sx,sy-8); c.lineTo(sx+6.5,sy); c.lineTo(sx,sy+8); c.lineTo(sx-6.5,sy)
    c.closePath()
    c.fillStyle = sun
    c.fill()
    c.lineWidth = 2
    c.strokeStyle = ink
    c.stroke()
    rings.forEach((ring,i)=>{
      const [x,y] = points[i+1], passed = i < next, here = i === next
      const r = Math.max(here ? 7 : 4.8,ring.r*v.s)
      c.globalAlpha = (racing ? 1 : .6)*(passed ? .4 : 1)
      c.beginPath()
      c.arc(x,y,r,0,2*Math.PI)
      c.fillStyle = cool
      c.fill()
      c.lineWidth = 2
      c.strokeStyle = ink
      c.stroke()
      // The finish wears a ring of paper.
      if (i === rings.length-1) {
        c.beginPath()
        c.arc(x,y,r+3.2,0,2*Math.PI)
        c.lineWidth = 2.4
        c.strokeStyle = paper
        c.stroke()
      }
      if (r >= 9) {
        c.font = "italic 800 "+Math.min(14,r*1.1)+"px 'Barlow Condensed',sans-serif"
        if ('letterSpacing' in c) c.letterSpacing = '0px'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillStyle = ink
        c.fillText(String(i+1),x,y+.5)
      }
    })
    c.globalAlpha = 1
  }

  // Explorable buildings, subway entrances and helicopters
  // (expansion registry): amber diamonds, green M discs and cyan
  // H discs with names, always drawn so they are easy to find —
  // pick a building or station and confirm to go there; follow
  // the H, which moves with its ship, to swing from it.
  function places() {
    const list = mapPlaces()
    if (!list.length) return
    c.globalAlpha = 1
    for (const place of list) {
      const [x,y] = project(v,place.x,place.z)
      if (x < -40 || y < -40 || x > size[0]+40 || y > size[1]+40) continue
      const subway = place.kind === 'subway', exit = place.kind === 'exit', crime = place.kind === 'crime'
      const heli = place.kind === 'helicopter'
      const collectible = place.kind === 'backpack' || place.kind === 'photo'
      const s = subway||crime||heli ? 9 : exit||collectible ? 6.5 : 8
      c.beginPath()
      if (subway || exit || crime || heli || collectible) c.arc(x,y,s,0,2*Math.PI)
      else {
        c.moveTo(x,y-s); c.lineTo(x+s,y); c.lineTo(x,y+s); c.lineTo(x-s,y)
        c.closePath()
      }
      c.fillStyle = subway ? '#2fbf71' : exit ? '#f2c230' : crime ? '#ff2a3c'
        : heli ? '#38e1ff'
        : place.kind === 'backpack' ? '#ffc24d'
        : place.kind === 'photo' ? '#7fd4ff'
        : place.kind === 'landmark' ? '#7fd4ff' : '#ffb03a'
      c.fill()
      c.lineWidth = 2.2
      c.strokeStyle = ink
      c.stroke()
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      if (subway || crime || heli || collectible) {
        c.font = "800 10px Barlow,sans-serif"
        c.fillStyle = crime ? '#fff' : heli ? ink : '#06281a'
        c.fillText(crime ? '!' : heli ? 'H' : place.kind === 'backpack' ? 'B'
          : place.kind === 'photo' ? '◉' : 'M',x,y+.5)
      }
      // Collectibles are many: their names wait for a close zoom,
      // where the marker is a destination rather than clutter. A
      // crime's briefing rides under its name (mapPlaceLabelLines),
      // smaller and shrunk to the sheet like the legend, so the
      // marker briefs the fight before it is picked.
      if (!exit && (!collectible || v.s > .12)) {
        if ('letterSpacing' in c) c.letterSpacing = '0px'
        c.lineWidth = 3.5
        c.strokeStyle = 'rgba(20,15,40,.85)'
        mapPlaceLabelLines(place).forEach((line,i)=>{
          let px = i ? 10 : 12
          c.font = `700 ${px}px Barlow,sans-serif`
          const w = c.measureText(line).width
          if (w > size[0]-16) {
            px = Math.max(8,px*(size[0]-16)/w)
            c.font = `700 ${px}px Barlow,sans-serif`
          }
          c.strokeText(line,x,y+s+9+i*13)
          c.fillStyle = i ? '#ffd98a' : paper
          c.fillText(line,x,y+s+9+i*13)
        })
      }
    }
    // Legend, bottom centre clear of the scale bar, shrunk to fit
    // a narrow sheet rather than clipped at both ends.
    const label = MAP_PLACES_LEGEND
    let px = 12
    c.font = `700 ${px}px Barlow,sans-serif`
    let w = c.measureText(label).width+24
    if (w > size[0]-16) {
      px = Math.max(8.5,px*(size[0]-16)/w)
      c.font = `700 ${px}px Barlow,sans-serif`
      w = c.measureText(label).width+24
    }
    const x = size[0]/2-w/2, y = size[1]-34
    c.beginPath()
    c.roundRect(x,y,w,22,11)
    c.fillStyle = 'rgba(20,15,40,.72)'
    c.fill()
    c.fillStyle = paper
    c.textAlign = 'center'; c.textBaseline = 'middle'
    c.fillText(label,size[0]/2,y+11.5)
  }

  // District crime tracker: level, next unlock, and per-district
  // crimes stopped / backpacks / photo, read fresh from the saved
  // progression each draw so a crime stopped since opening shows.
  function tracker() {
    if (size[0] < 560) return
    let prog
    try { prog = createProgression({city:mapName}) } catch { return }
    const rows = prog.tracker()
    const rowH = rows.length > 10 ? 15 : 17
    const w = 248, h = 52+rows.length*rowH+8
    if (h > size[1]-90) return
    const x = 10, y = 48
    c.globalAlpha = 1
    c.beginPath(); c.roundRect(x,y,w,h,10)
    c.fillStyle = 'rgba(20,15,40,.78)'; c.fill()
    c.lineWidth = 1.4; c.strokeStyle = 'rgba(255,237,207,.35)'; c.stroke()
    c.textAlign = 'left'; c.textBaseline = 'middle'
    c.font = "800 14px Barlow,sans-serif"; c.fillStyle = paper
    const p = prog.progress
    c.fillText(`LVL ${p.level} · ${prog.title}`,x+12,y+16)
    c.font = "600 11px Barlow,sans-serif"; c.fillStyle = '#ffd98a'
    const next = prog.nextUnlock
    c.fillText((p.need ? `${p.into}/${p.need} XP` : 'MAX LEVEL')+
      (next ? ` · Next LVL ${next.level}: ${next.label}` : ''),x+12,y+34)
    rows.forEach((row,i) => {
      const ry = y+52+i*rowH+rowH/2
      c.font = "700 11.5px Barlow,sans-serif"
      c.fillStyle = row.complete ? '#7be495' : paper
      c.fillText((row.complete ? '✓ ' : '')+row.name,x+12,ry)
      c.textAlign = 'right'
      c.fillStyle = '#ff8a94'
      c.fillText(`!${row.crimes}`,x+w-92,ry)
      c.fillStyle = '#ffc24d'
      c.fillText(`🎒${row.backpacks}/${row.backpacksTotal}`,x+w-44,ry)
      c.fillStyle = row.photo ? '#7be495' : '#7fd4ff'
      c.fillText(row.photo ? '◉✓' : '◉○',x+w-12,ry)
      c.textAlign = 'left'
    })
  }

  // The spot picked to go to: a pin of sunlight standing on it.
  function marker() {
    if (!pin) return
    const [x,y] = project(v,...pin)
    c.globalAlpha = 1
    c.beginPath()
    c.ellipse(x,y,7,3,0,0,2*Math.PI)
    c.fillStyle = 'rgba(20,15,40,.45)'
    c.fill()
    c.beginPath()
    c.moveTo(x,y)
    c.bezierCurveTo(x-3,y-9,x-10,y-14,x-10,y-21)
    c.arc(x,y-21,10,Math.PI,0)
    c.bezierCurveTo(x+10,y-14,x+3,y-9,x,y)
    c.closePath()
    c.fillStyle = sun
    c.fill()
    c.lineJoin = 'round'
    c.lineWidth = 2.4
    c.strokeStyle = ink
    c.stroke()
    c.beginPath()
    c.arc(x,y-21,3.6,0,2*Math.PI)
    c.fillStyle = ink
    c.fill()
  }

  // You: the corner map's arrow, turned the way the view looks, kept on
  // the map's edge when you are off it.
  function you() {
    const p = motor.position, e = camera.matrixWorld.elements
    let fx = -e[8], fz = -e[10]
    const fl = Math.hypot(fx,fz) || 1
    fx /= fl; fz /= fl
    const [nx,nz] = plan.north
    let [x,y] = project(v,p.x,p.z)
    const edge = 16, off = x < edge || y < edge || x > size[0]-edge || y > size[1]-edge
    x = Math.min(size[0]-edge,Math.max(edge,x))
    y = Math.min(size[1]-edge,Math.max(edge,y))
    c.save()
    c.translate(x,y)
    c.rotate(Math.atan2(fz*nx-fx*nz,fx*nx+fz*nz))
    c.globalAlpha = off ? .7 : 1
    c.beginPath()
    c.arc(0,0,15,0,2*Math.PI)
    c.fillStyle = 'rgba(255,237,207,.22)'
    c.fill()
    const s = 8
    c.beginPath()
    c.moveTo(0,-s*1.3)
    c.lineTo(s*.85,s)
    c.lineTo(0,s*.45)
    c.lineTo(-s*.85,s)
    c.closePath()
    c.fillStyle = arrow
    c.fill()
    c.lineJoin = 'round'
    c.lineWidth = 2.2
    c.strokeStyle = ink
    c.stroke()
    c.restore()
  }

  // North, always up, and a scale bar.
  function furniture() {
    c.globalAlpha = 1
    c.beginPath()
    c.arc(23,23,14,0,2*Math.PI)
    c.fillStyle = ink
    c.fill()
    c.beginPath()
    c.moveTo(23,4); c.lineTo(28,11); c.lineTo(18,11)
    c.closePath()
    c.fillStyle = sun
    c.fill()
    c.font = "800 13px Barlow,sans-serif"
    if ('letterSpacing' in c) c.letterSpacing = '0px'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = paper
    c.fillText('N',23,25)
    const metres = measureBar(v.s), w = metres*v.s, y = size[1]-14, x = 14
    c.fillStyle = ink
    c.fillRect(x-2,y-5,w+4,8)
    c.fillStyle = paper
    c.fillRect(x,y-3,w/2,4)
    c.font = "italic 800 13px 'Barlow Condensed',sans-serif"
    c.textAlign = 'left'
    c.textBaseline = 'bottom'
    c.lineWidth = 3.2
    c.strokeStyle = ink
    const text = metres >= 1000 ? metres/1000+' km' : metres+' m'
    c.strokeText(text,x,y-7)
    c.fillText(text,x,y-7)
  }

  async function open(origin) {
    from = origin
    if (!made) build()
    view('atlas')
    // A pick goes somewhere whenever the player may be moved; during a
    // run, going ends it, and the button says so.
    roam = !!trip?.free()
    pin = null
    bar.hidden = true
    const ending = roam && !!trip?.ends?.()
    bar.querySelector('[data-go="yes"] span').textContent = goWords(ending)
    const kind = device()
    how.textContent = howWords(roam,ending,kind)
    how.classList.toggle('only',!roam)
    // The card takes the keys (+, -, the arrows), with no ring on the map.
    host.focus({preventScroll:true})
    if (!plan) {
      sheet.classList.add('waiting')
      preparing ??= prepare().catch(error=>{ preparing = null; throw error })
      try { await preparing }
      catch (error) {
        console.error('Map:',error)
        how.textContent = 'The map could not be drawn.'
        return
      } finally { sheet.classList.remove('waiting') }
      if (host.hidden) return
    }
    home(!v)
    drawn = 0
    ask()
  }

  // Gamepad: D-pad/left stick pan, LB/RB and right stick zoom,
  // A picks at the centre cursor (again to go), X clears the pin.
  function navigate(step) {
    if (!v || host.hidden) return
    padCursor = true
    const px = Math.min(size[0],size[1])*.22
    if (step === 0) { if (pin) go(); else pick(size[0]/2,size[1]/2) }
    else if (step === 4) drop()
    else if (Math.abs(step) === 3) v = zoom(v,step > 0 ? 1.6 : 1/1.6,size[0]/2,size[1]/2,limits)
    else if (Math.abs(step) === 1) v = pan(v,size[0]/2,size[1]/2,size[0]/2-step*px,size[1]/2)
    else if (Math.abs(step) === 2) v = pan(v,size[0]/2,size[1]/2,size[0]/2,size[1]/2-Math.sign(step)*px)
    v = keep(v,box,limits)
    ask()
  }
  function padAxes(x, y, u, vAxis, dt) {
    if (!v || host.hidden) return
    if (Math.abs(x) > .08 || Math.abs(y) > .08) {
      padCursor = true
      const speed = Math.min(size[0],size[1])*1.15*dt
      v = pan(v,size[0]/2,size[1]/2,size[0]/2-x*speed,size[1]/2-y*speed)
    }
    if (Math.abs(vAxis) > .08) {
      padCursor = true
      v = zoom(v,Math.exp(-vAxis*dt*1.8),size[0]/2,size[1]/2,limits)
    }
    v = keep(v,box,limits)
    ask()
  }
  return {open, navigate, padAxes,
    get showing(){ return !!made && !host.hidden },
    get from(){ return from }}
}

// A ring of points [x, z, ...] onto a path.
function ring(path,r) {
  path.moveTo(r[0],r[1])
  for (let i = 2; i < r.length; i += 2) path.lineTo(r[i],r[i+1])
  path.closePath()
}

// A turned footprint's four corners: local +z turns toward +x with yaw.
function corners(path,b,i) {
  const x = b[i], z = b[i+1], w = b[i+2], d = b[i+3], cos = Math.cos(b[i+4]), sin = Math.sin(b[i+4])
  const at = (u,s) => [x+u*cos+s*sin,z-u*sin+s*cos]
  path.moveTo(...at(-w,-d))
  path.lineTo(...at(w,-d))
  path.lineTo(...at(w,d))
  path.lineTo(...at(-w,d))
  path.closePath()
}

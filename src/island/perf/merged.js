// The small meshes every near tile brings in the same material (its plain
// walls, its roofs) drawn as one: a tile's vertices are appended to one
// store and taken out of the index again when the tile leaves, so thirty
// tiles cost one draw, and an arrival sends only its own vertices to the
// card. The room a tile leaves is given to a later one; the store is made
// again, larger and closed up, only when nothing fits. The index works
// the same way: a tile's corners are written where there is room and
// blanked (triangles of no size) when it leaves, so a tile coming or
// going sends only its own corners, and the whole index is written again
// only when too much of it is blank. A tile's corners are kept nowhere
// else: closing the index up reads them back out of the index itself (in
// place order, so a tile never overwrites one not yet read), and a store
// made again first moves them in the old index by however far its
// vertices moved, then writes the new index from the old.
// Room to grow is half as much again
// (GROW): the slack is held twice, in the arrays here and in the buffers
// on the card, and at two and a half times it averaged two thirds of the
// live bytes again across the walls, roofs and road stores; half as much
// again keeps rebuilds geometric while holding about a quarter.
import {BufferAttribute,BufferGeometry,DynamicDrawUsage,Float16BufferAttribute,Mesh,Sphere,Vector3} from 'three'

const everywhere = new Sphere(new Vector3(),1e7)
const GROW = 1.5

// material, name: of the one mesh; add(mesh) and remove(mesh) put it in
// and out of the scene as it is made again. Returns
// {add(key, geometry), remove(key), mesh, stats()}.
export function merged({material,name,add,remove,shadow = true}) {
  const tiles = new Map()
  // source: the old index's array between a rebuild and the reindex that
  // follows it in the same add, holding the live tiles' corners at their
  // places; null the rest of the time, when the index itself holds them.
  let layout = null, store = null, mesh = null, index = null, source = null, live = 0
  // Room in a row of slots (the vertex store, the index): `used` slots
  // from the start are taken or free again, `free` the runs free again,
  // [start, count], in order, never touching.
  const row = () => ({cap:0,used:0,free:[]})
  let spots = row(), corners = row()
  // Room for n: the smallest free run that fits, else the end of the row; -1 if neither.
  function room(r,n) {
    const free = r.free
    let best = -1
    for (let k = 0; k < free.length; k++) if (free[k][1] >= n && (best < 0 || free[k][1] < free[best][1])) best = k
    if (best >= 0) {
      const [start,count] = free[best]
      if (count === n) free.splice(best,1)
      else free[best] = [start+n,count-n]
      return start
    }
    if (r.used+n > r.cap) return -1
    r.used += n
    return r.used-n
  }
  function release(r,start,count) {
    const free = r.free
    let k = 0
    while (k < free.length && free[k][0] < start) k++
    free.splice(k,0,[start,count])
    // Join with the runs on either side.
    if (k+1 < free.length && free[k][0]+free[k][1] === free[k+1][0]) free.splice(k,2,[free[k][0],free[k][1]+free[k+1][1]])
    if (k > 0 && free[k-1][0]+free[k-1][1] === free[k][0]) free.splice(k-1,2,[free[k-1][0],free[k-1][1]+free[k][1]])
    // A run at the end goes back to the open room.
    const last = free.at(-1)
    if (last && last[0]+last[1] === r.used) { r.used = last[0]; free.pop() }
  }
  const blank = r => r.free.reduce((n,f) => n+f[1],0)
  // A store of `size` vertices holding what is live, packed.
  function rebuild(size) {
    const next = {}
    for (const [k,a] of Object.entries(layout)) next[k] = new a.array(size*a.itemSize)
    const from = index?.array ?? source
    let at = 0
    for (const t of tiles.values()) {
      for (const [k,a] of Object.entries(layout)) next[k].set(store[k].subarray(t.start*a.itemSize,(t.start+t.count)*a.itemSize),at*a.itemSize)
      // The tile's corners move with its vertices, in the old index.
      const moved = at-t.start
      if (moved && from) for (let i = t.at; i < t.at+t.corners; i++) from[i] += moved
      t.start = at
      at += t.count
    }
    source = from ?? null
    store = next
    spots = {cap:size,used:at,free:[]}
    const geometry = new BufferGeometry()
    for (const [k,a] of Object.entries(layout)) {
      const attribute = a.half ? new Float16BufferAttribute(0,a.itemSize,a.normalized) : new BufferAttribute(store[k],a.itemSize,a.normalized)
      if (a.half) { attribute.array = store[k]; attribute.count = size }
      attribute.setUsage(DynamicDrawUsage)
      geometry.setAttribute(k,attribute)
    }
    index = null
    corners = row()
    if (mesh) {
      remove(mesh)
      mesh.geometry.dispose()
    }
    mesh = new Mesh(geometry,material)
    mesh.name = name
    mesh.castShadow = shadow
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false
    mesh.frustumCulled = false
    mesh.userData.dynamic = false
    // Never culled, in the picture or in a shadow map.
    geometry.boundingSphere = everywhere
    add(mesh)
  }
  // The index of everything live, written whole and closed up, with room
  // for `more` corners after it.
  function reindex(more = 0) {
    let n = 0
    for (const t of tiles.values()) n += t.corners
    const geometry = mesh.geometry
    const from = index?.array ?? source
    if (!index || n+more > corners.cap) {
      corners.cap = Math.max(1024,Math.ceil((n+more)*GROW))
      index = new BufferAttribute(new Uint32Array(corners.cap),1).setUsage(DynamicDrawUsage)
      geometry.setIndex(index)
    }
    // In place order: each tile lands at or before where it stood (the
    // tiles before it filled no more than the room before it), so closing
    // up in the same array never overwrites a tile not yet read.
    let at = 0
    for (const t of [...tiles.values()].sort((a,b) => a.at-b.at)) {
      if (t.corners) {
        if (index.array === from) index.array.copyWithin(at,t.at,t.at+t.corners)
        else index.array.set(from.subarray(t.at,t.at+t.corners),at)
      }
      t.at = at; at += t.corners
    }
    source = null
    corners.used = n
    corners.free = []
    index.clearUpdateRanges()
    index.addUpdateRange(0,n)
    index.needsUpdate = true
    drawn()
  }
  function drawn() {
    mesh.geometry.setDrawRange(0,corners.used)
    mesh.visible = corners.used > 0
  }
  // Write one tile's corners (its geometry's, naming its own vertices
  // from nought) where there is room for them, naming the store's.
  function write(t,own) {
    let at = room(corners,t.corners)
    if (at < 0) {
      // No room: the whole index again, larger, this tile last.
      reindex(t.corners)
      at = room(corners,t.corners)
    }
    t.at = at
    for (let i = 0; i < t.corners; i++) index.array[at+i] = own[i]+t.start
    index.addUpdateRange(at,t.corners)
    index.needsUpdate = true
    drawn()
  }
  // Blank a tile's corners; close the index up once a fifth of it is blank.
  function erase(t) {
    const n = t.corners
    release(corners,t.at,n)
    if (blank(corners) > Math.max(3072,.2*corners.used)) return reindex()
    if (t.at < corners.used) {
      index.array.fill(0,t.at,t.at+n)
      index.addUpdateRange(t.at,n)
      index.needsUpdate = true
    }
    drawn()
  }
  return {
    get mesh() { return mesh },
    add(key,geometry) {
      if (!geometry?.index || tiles.has(key)) return false
      const n = geometry.attributes.position.count
      layout ??= Object.fromEntries(Object.entries(geometry.attributes).map(([k,a]) =>
        [k,{array:a.array.constructor,itemSize:a.itemSize,normalized:a.normalized,half:!!a.isFloat16BufferAttribute}]))
      let start = store ? room(spots,n) : -1
      if (start < 0) {
        store ??= Object.fromEntries(Object.keys(layout).map(k => [k,new layout[k].array(0)]))
        rebuild(Math.max(4096,Math.ceil(GROW*(live+n))))
        start = room(spots,n)
      }
      for (const [k,a] of Object.entries(layout)) {
        store[k].set(geometry.attributes[k].array,start*a.itemSize)
        const attribute = mesh.geometry.attributes[k]
        attribute.addUpdateRange(start*a.itemSize,n*a.itemSize)
        attribute.needsUpdate = true
      }
      const t = {start,count:n,corners:geometry.index.array.length,at:0}
      // A store just made again has no index yet: the tiles already in
      // are written whole from the old index, with room for this one,
      // which then goes in after them.
      if (!index) reindex(t.corners)
      write(t,geometry.index.array)
      tiles.set(key,t)
      live += n
      return true
    },
    remove(key) {
      const t = tiles.get(key)
      if (!t) return
      tiles.delete(key)
      live -= t.count
      release(spots,t.start,t.count)
      erase(t)
    },
    // bytes: the store's whole room, slack included, on one side of the
    // card; the arrays here and the buffers there hold it each.
    // liveBytes: the same for what is live alone, so the slack is
    // bytes-liveBytes. No per-tile corner copy is held beside these.
    stats: () => {
      const stride = layout ? Object.values(layout)
        .reduce((n,a) => n+a.itemSize*a.array.BYTES_PER_ELEMENT,0) : 0
      const blankCorners = blank(corners)
      return {tiles:tiles.size,vertices:live,held:spots.used,room:spots.cap,
        corners:corners.used,indexRoom:corners.cap,blank:blankCorners,
        bytes:spots.cap*stride+corners.cap*4,
        liveBytes:live*stride+(corners.used-blankCorners)*4}
    }
  }
}

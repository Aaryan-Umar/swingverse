import test from 'node:test'
import assert from 'node:assert/strict'
import {fill,level,boundsOf} from '../src/island/perf/pool.js'
import {lodsOf,reachOf} from '../src/island/perf/lods.js'
import {kinds} from '../src/island/dress/index.js'

// n props in a row along x from x0, a metre apart, at z.
const row = (x0,z,n) => {
  const m = new Float32Array(16*n)
  for (let k = 0; k < n; k++) { m[16*k] = m[16*k+5] = m[16*k+10] = m[16*k+15] = 1; m[16*k+12] = x0+k; m[16*k+14] = z }
  return {matrices:m,colors:null,n,box:boundsOf(m)}
}

test('props are sorted into levels of detail by their own distance',() => {
  const levels = [level(10),level(40)]
  fill(levels,[row(0,0,100)],0,0)
  assert.equal(levels[0].n,10,'the nearest ten in full')
  assert.equal(levels[1].n,30,'the next thirty lighter')
  assert.equal(levels[0].m[12],0)
  assert.equal(levels[1].m[12],10)
  assert.ok(levels[0].c.subarray(0,30).every(v => v === 1),'untinted props are white')
})

test('a tile inside one level is taken whole, one past the reach not at all',() => {
  const levels = [level(50),level(200)]
  const near = row(0,5,20), mid = row(100,0,20), far = row(1000,0,20)
  near.colors = new Float32Array(60).fill(.5)
  fill(levels,[near,mid,far],0,0)
  assert.deepEqual(levels.map(l => l.n),[20,20])
  assert.equal(levels[0].c[0],.5)
  // Sorting again starts afresh.
  fill(levels,[near,mid,far],1000,0)
  assert.deepEqual(levels.map(l => l.n),[20,0])
  // Drawn in to half the distances.
  fill(levels,[near,mid,far],0,0,.5)
  assert.deepEqual(levels.map(l => l.n),[20,0])
})

test('a kind over its budget draws in only past the near ring',() => {
  const levels = [level(50),level(300)]
  const props = row(0,0,300)
  fill(levels,[props],0,0,.25,200)
  assert.deepEqual(levels.map(l => l.n),[50,150],'all within 200 m, each in its own model')
  fill(levels,[props],0,0,.25)
  assert.deepEqual(levels.map(l => l.n),[13,62])
  // A scale of 1 is the same with or without the ring.
  fill(levels,[props],0,0,1,200)
  assert.deepEqual(levels.map(l => l.n),[50,250])
})

test('the light setting\'s distances are never short of the full one\'s in the near ring',() => {
  assert.equal(reachOf(300,true,200),300)
  assert.equal(reachOf({high:520,low:0},true,200),200)
  assert.equal(reachOf({high:520,low:0},false,200),520)
  assert.equal(reachOf({high:120,low:70},true,200),120)
  assert.equal(reachOf({high:900,low:520},true,200),520)
  assert.equal(reachOf({high:150},true,200),undefined)
  assert.equal(reachOf({high:120,low:70},true),70,'no ring, the light setting\'s own')
  // Every dressing kind: the same reach and models within 200 m on both settings.
  for (const [name,k] of Object.entries(kinds)) {
    const high = reachOf(k.reach,false,200) ?? 400, light = reachOf(k.reach,true,200) ?? 400
    assert.ok(light >= Math.min(high,200),name+' reach')
    const near = l => l.filter(m => m.from < 200).map(m => m.from)
    assert.deepEqual(near(lodsOf(k,true,200)),near(lodsOf(k,false,200)),name+' models')
  }
})

test('a kind\'s lighter models are read for the graphics setting, nearest first',() => {
  const g = n => ({index:{count:n*3}})
  const kind = {lods:[{from:{high:150},geometry:() => g(28)},{from:{high:65,low:42},geometry:() => g(94)}]}
  assert.deepEqual(lodsOf(kind,false).map(l => [l.from,l.geometry.index.count/3]),[[65,94],[150,28]])
  assert.deepEqual(lodsOf(kind,true).map(l => l.from),[42])
  // One model, given as a geometry, with one distance for both settings.
  const one = g(40)
  assert.deepEqual(lodsOf({lod:{from:90,geometry:one}},true),[{from:90,geometry:one}])
  assert.deepEqual(lodsOf({},false),[])
  // The dressing's own kinds: every lighter model keeps the attributes of the full one.
  for (const [name,k] of Object.entries(kinds)) for (const low of [false,true]) for (const l of lodsOf(k,low))
    for (const a of ['position','normal','color','surface','uv']) assert.ok(l.geometry.attributes[a],name+' '+a)
})

test('far walls behind a neighbour are left out, or start at its roof',async () => {
  const {wallFeet,buildFarTier} = await import('../src/island/far.js')
  const {heightAt} = await import('../src/island/scale.js')
  const rect = (x,z,w,d) => Float32Array.from([x,z,x+w,z,x+w,z+d,x,z+d])
  // Three in a row along x: 20 m, 20 m and 40 m tall; one alone.
  const rings = [rect(0,0,10,20),rect(10,0,10,20),rect(20,0,10,20),rect(100,100,10,20)]
  const far = {count:4,id:[1,2,3,4],bin:[1,2,3,4],height:[200,200,400,200],family:[0,0,0,0],tile:[0,0,0,0],ring:b => rings[b]}
  const feet = wallFeet(far)
  assert.equal(feet.of(3),null,'a free building keeps every wall')
  assert.equal(feet.of(0).filter(v => v === Infinity).length,1)
  assert.equal(feet.of(1).filter(v => v === Infinity).length,2,'both party walls of the middle one')
  assert.deepEqual(Array.from(feet.of(2)).filter(v => v > 0),[Math.fround(heightAt(20))],'the tower shows above its neighbour')
  const grid = {i0:0,j0:0,cols:1,rows:1}
  const all = buildFarTier(far,grid,[0,1,0,1]), seen = buildFarTier(far,grid,[0,1,0,1],feet)
  // Three walls hidden of sixteen: two triangles each.
  assert.equal(all.blocks.index.count-seen.blocks.index.count,3*6)
  const y = seen.blocks.attributes.position.array.filter((_,k) => k%3 === 1)
  assert.ok(y.some(v => Math.abs(v-(-19.2+heightAt(20))) < 1e-3),'a wall starts at the lower roof')
  // A building left out hides nothing.
  const open = wallFeet(far,bin => bin === 2)
  assert.equal(open.of(0),null)
})

test('a distant far region draws each building as its own box',async () => {
  const {wallFeet,buildFarTier} = await import('../src/island/far.js')
  const rect = (x,z,w,d) => [x,z,x+w,z,x+w,z+d,x,z+d]
  // A notched house in a row of three, and an L-shaped block that does not fill its box.
  const notched = [10,0,20,0,20,20,16,20,16,17,13,17,13,20,10,20]
  const ell = [100,100,160,100,160,120,120,120,120,160,100,160]
  const rings = [rect(0,0,10,20),notched,rect(20,0,10,20),ell].map(r => Float32Array.from(r))
  const far = {count:4,id:[1,2,3,4],bin:[1,2,3,4],height:[200,200,200,300],family:[0,0,0,0],tile:[0,0,0,0],ring:b => rings[b]}
  const feet = wallFeet(far), grid = {i0:0,j0:0,cols:1,rows:1}
  const full = buildFarTier(far,grid,[0,1,0,1],feet), simple = buildFarTier(far,grid,[0,1,0,1],feet,true)
  // One tile: its span covers the whole index.
  assert.deepEqual([...full.spans],[0,0,full.blocks.index.count])
  const triangles = g => g.index.count/3
  assert.ok(triangles(simple.blocks) < triangles(full.blocks))
  // The row: two walls and a roof for the middle house, three walls for the ends; the L keeps its outline.
  assert.equal(triangles(simple.blocks),(2+3+3)*2+3*2+6*2+4)
  const top = g => Math.max(...g.attributes.position.array.filter((_,k) => k%3 === 1))
  assert.equal(top(simple.blocks),top(full.blocks))
  const xs = simple.blocks.attributes.position.array.filter((_,k) => k%3 === 0)
  assert.ok(Math.abs(Math.min(...xs)) < 1e-3 && Math.abs(Math.max(...xs)-160) < 1e-3)
})

test('a tile brings its massing alone to cast the wide shadows',async () => {
  const {Shell} = await import('../src/island/build.js')
  const shell = new Shell()
  shell.walls([0,0,10,0,10,10,0,10],0,30)
  shell.lid({points:[0,0,10,0,10,10,0,10],faces:[[0,1,2],[0,2,3]]},30)
  shell.box(5,32,5,4,4,2,Math.PI/2)
  const g = shell.geometry()
  assert.deepEqual(Object.keys(g.attributes),['position'])
  assert.equal(g.index.count/3,8+2+10)
  // Bounds are worked out while the positions are still held.
  assert.ok(g.boundingSphere.radius > 15 && g.boundingSphere.radius < 20)
  const p = g.attributes.position.array, xs = [], zs = []
  for (let k = 3*(16+4); k < p.length; k += 3) { xs.push(p[k]); zs.push(p[k+2]) }
  // The box, turned a quarter: 2 wide in x, 4 in z.
  assert.ok(Math.abs(Math.max(...xs)-Math.min(...xs)-2) < 1e-4 && Math.abs(Math.max(...zs)-Math.min(...zs)-4) < 1e-4)
  assert.equal(new Shell().geometry(),null)
})

test('a mesh kilometres wide is cut into squares that draw the same triangles',async () => {
  const {split,spread,chunk,SQUARE} = await import('../src/island/perf/chunks.js')
  const {BufferGeometry,BufferAttribute,Float16BufferAttribute,Mesh,MeshBasicMaterial,Group} = await import('three')
  // Four quads, 3 km apart along x, sharing nothing.
  const p = [], c = [], h = [], idx = []
  for (let q = 0; q < 4; q++) {
    const x = q*3000
    p.push(x,0,0,x+10,0,0,x+10,5,0,x,5,0)
    for (let v = 0; v < 4; v++) { c.push(q*10+v,0,0); h.push(q) }
    idx.push(4*q,4*q+1,4*q+2,4*q,4*q+2,4*q+3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array(p),3))
  g.setAttribute('color',new BufferAttribute(new Uint8Array(c),3,true))
  g.setAttribute('cell',new Float16BufferAttribute(new Uint16Array(h),1))
  g.setIndex(new BufferAttribute(new Uint16Array(idx),1))
  const parts = split(g,2500)
  assert.equal(parts.length,4)
  for (const part of parts) {
    assert.equal(part.index.count,6)
    assert.equal(part.attributes.position.count,4)
    assert.ok(part.attributes.color.normalized && part.attributes.cell.isFloat16BufferAttribute)
    assert.ok(part.boundingSphere.radius < 10)
    // Each square keeps its own quad's colours.
    const q = Math.round(part.attributes.position.array[0]/3000)
    assert.deepEqual([...part.attributes.color.array].filter((_,k) => k%3 === 0),[0,1,2,3].map(v => q*10+v))
  }
  assert.equal(split(g,1e6),null)
  // Squares that must hold four triangles each on average are made twice as wide.
  assert.deepEqual([spread(g,2500),spread(g,5000),spread(g,1e6)],[4,2,1])
  const few = new Group().add(new Mesh(g.clone(),new MeshBasicMaterial()))
  assert.equal(chunk(few,{size:2500,triangles:8,each:4}),2)
  assert.deepEqual(few.children[0].children.map(m => m.geometry.index.count),[12,12])
  // The mesh stays, drawing nothing, with its squares under it.
  const mesh = new Mesh(g,new MeshBasicMaterial()), root = new Group()
  mesh.name = 'Shores'
  root.add(mesh)
  assert.equal(chunk(root,{size:2500,triangles:8}),4)
  assert.equal(mesh.children.length,4)
  assert.equal(mesh.material.visible,false)
  assert.ok(mesh.children.every(m => m.name === 'Shores' && m.frustumCulled))
  assert.equal(chunk(root,{size:2500,triangles:8}),0)
  // Where several runs are drawn at once: not cut but sorted by square, one
  // run each, each its own ground; the squares it came with, where it did.
  const attached = []
  const runs = {multi:true,attach:(o,c,on,groups) => attached.push([o,c,groups])}
  const sorted = new Mesh(g.clone(),new MeshBasicMaterial())
  assert.equal(chunk(new Group().add(sorted),{triangles:8,margin:60,runs}),4)
  assert.equal(sorted.children.length,0)
  assert.equal(sorted.frustumCulled,false)
  assert.equal(attached.length,1)
  const [o,squares,groups] = attached[0]
  assert.equal(o,sorted)
  assert.equal(squares.length,4*SQUARE)
  assert.ok(squares[5] > 60 && squares[5] < 70,'the margin on its radius')
  assert.deepEqual(groups.map(r => r.members),[[0],[1],[2],[3]])
  const given = new Mesh(g.clone(),new MeshBasicMaterial())
  given.userData.sorted = new Float32Array(2*SQUARE).fill(1)
  chunk(given,{triangles:8,runs})
  assert.equal(attached[1][1].length,2*SQUARE)
  assert.equal(given.userData.sorted,undefined)
  // A mesh with a hook of its own, or not where its vertices are, is cut.
  const hooked = new Mesh(g.clone(),new MeshBasicMaterial())
  hooked.onBeforeRender = () => {}
  assert.equal(chunk(hooked,{size:2500,triangles:8,runs}),4)
  const moved = new Mesh(g.clone(),new MeshBasicMaterial())
  moved.position.x = 5
  moved.updateMatrix()
  assert.equal(chunk(moved,{size:2500,triangles:8,runs}),4)
  assert.equal(attached.length,2)
  // A mesh whose index its owner keeps, to write again as the view turns
  // (render/keep.js), is cut as before: neither sorted nor let go, so a
  // rewrite after its first draw finds its array.
  const {keep} = await import('../src/render/keep.js')
  const watched = new Mesh(g.clone(),new MeshBasicMaterial()), index = watched.geometry.index, order = index.array.slice()
  keep(index)
  assert.equal(chunk(new Group().add(watched),{size:2500,triangles:8,free:true,runs}),4)
  assert.equal(attached.length,2)
  index.onUploadCallback()
  assert.deepEqual(index.array,order)
  // Without several runs at once, cut as before.
  assert.equal(chunk(new Mesh(g.clone(),new MeshBasicMaterial()),{size:2500,triangles:8,runs:{multi:false}}),4)
  // A geometry that is written again while the game runs stays whole.
  const live = new Mesh(parts[0].clone(),new MeshBasicMaterial())
  live.geometry.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0,1,0,0,1,1,0,9000,0,0,9001,0,0,9001,1,0]),3))
  live.geometry.setIndex(new BufferAttribute(new Uint16Array([0,1,2,3,4,5]),1))
  for (const n of ['color','cell']) live.geometry.deleteAttribute(n)
  assert.equal(split(live.geometry,2500).length,2)
  live.geometry.index.setUsage(35048)
  assert.equal(chunk(live,{size:2500,triangles:2}),0)
  // A mesh drawn by its squares in view (perf/runs.js) is cut already.
  live.geometry.index.setUsage(35044)
  live.userData.runs = true
  assert.equal(chunk(live,{size:2500,triangles:2}),0)
  delete live.userData.runs
  assert.equal(chunk(live,{size:2500,triangles:2}),2)
})

test('the tiles\' small meshes are drawn as one and close up when tiles leave',async () => {
  const {merged} = await import('../src/island/perf/merged.js')
  const {BufferGeometry,BufferAttribute,Float16BufferAttribute,MeshBasicMaterial} = await import('three')
  const quad = (x,tag) => {
    const g = new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(new Float32Array([x,0,0,x+1,0,0,x+1,1,0,x,1,0]),3))
    g.setAttribute('color',new BufferAttribute(new Uint8Array(12).fill(tag),3,true))
    g.setAttribute('bay',new Float16BufferAttribute(new Uint16Array(8).fill(tag),2))
    g.setIndex(new BufferAttribute(new Uint16Array([0,1,2,0,2,3]),1))
    return g
  }
  const scene = new Set()
  const one = merged({material:new MeshBasicMaterial(),name:'walls',add:m => scene.add(m),remove:m => scene.delete(m)})
  assert.equal(one.add('a',quad(0,1)),true)
  assert.equal(one.add('b',quad(10,2)),true)
  assert.equal(one.add('b',quad(10,2)),false)
  assert.equal(scene.size,1)
  // What is drawn: the corners in the index, but for the blanked triangles (three corners the same).
  const drawn = () => {
    const g = one.mesh.geometry, p = g.attributes.position.array, c = g.attributes.color.array, ix = g.index.array, out = []
    for (let k = 0; k < g.drawRange.count; k += 3) if (ix[k] !== ix[k+1] || ix[k+1] !== ix[k+2])
      for (let j = 0; j < 3; j++) out.push([p[3*ix[k+j]],c[3*ix[k+j]]])
    return out
  }
  assert.deepEqual(drawn().map(v => v[0]),[0,1,1,0,1,0,10,11,11,10,11,10])
  assert.ok(one.mesh.geometry.attributes.bay.isFloat16BufferAttribute && one.mesh.geometry.attributes.color.normalized)
  one.remove('a')
  assert.deepEqual(drawn(),[[10,2],[11,2],[11,2],[10,2],[11,2],[10,2]])
  // A tile that leaves blanks its own corners and sends only those; the others stay where they are.
  assert.deepEqual(one.mesh.geometry.index.updateRanges.at(-1),{start:0,count:6})
  assert.deepEqual([...one.mesh.geometry.index.array.subarray(0,12)],[0,0,0,0,0,0,4,5,6,4,6,7])
  assert.equal(one.stats().blank,6)
  // Tiles come and go for a long time: the room they leave is used again, so the store stops growing.
  for (let k = 0; k < 40; k++) one.add('t'+k,quad(100+k,3))
  const made = one.mesh, size = one.stats().room
  for (let k = 40; k < 6000; k++) {
    one.remove('t'+(k-40))
    one.add('t'+k,quad(100+k,3))
  }
  const s = one.stats()
  assert.equal(s.tiles,41)
  assert.equal(s.vertices,164)
  assert.equal(s.room,size)
  assert.equal(one.mesh,made)
  assert.equal(scene.size,1)
  // The room a tile leaves in the index is used again too: it stays closed up.
  assert.equal(s.blank,0)
  assert.equal(s.corners,41*6)
  assert.deepEqual(drawn().map(v => v[0]).filter((_,k) => k%6 === 0).sort((a,b) => a-b),[10,...Array.from({length:40},(_,k) => 6060+k)])
  // A tile too large for any gap makes the store again, larger; all still draws.
  const big = new BufferGeometry()
  big.setAttribute('position',new BufferAttribute(new Float32Array(3*9000).fill(7),3))
  big.setAttribute('color',new BufferAttribute(new Uint8Array(3*9000),3,true))
  big.setAttribute('bay',new Float16BufferAttribute(new Uint16Array(2*9000),2))
  big.setIndex(new BufferAttribute(new Uint16Array([0,1,2]),1))
  one.add('big',big)
  assert.ok(one.stats().room > size && one.mesh !== made && scene.size === 1)
  assert.deepEqual(drawn().map(v => v[0]).filter((_,k) => k%6 === 0 && k < 246).sort((a,b) => a-b),[10,...Array.from({length:40},(_,k) => 6060+k)])
  assert.deepEqual(drawn().slice(-3).map(v => v[0]),[7,7,7])
})

test('the merged store grows by half as much again, and says what its room costs',async () => {
  const {merged} = await import('../src/island/perf/merged.js')
  const {BufferGeometry,BufferAttribute,MeshBasicMaterial} = await import('three')
  // 6000 vertices at 15 bytes each, 9000 corners: past the smallest room,
  // so the growth share alone sets the store's size.
  const tile = () => {
    const g = new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(new Float32Array(3*6000),3))
    g.setAttribute('color',new BufferAttribute(new Uint8Array(3*6000),3,true))
    const index = new Uint32Array(9000)
    for (let k = 0; k < index.length; k++) index[k] = k%6000
    g.setIndex(new BufferAttribute(index,1))
    return g
  }
  const scene = new Set()
  const one = merged({material:new MeshBasicMaterial(),name:'walls',add:m => scene.add(m),remove:m => scene.delete(m)})
  assert.deepEqual(one.stats(),{tiles:0,vertices:0,held:0,room:0,corners:0,indexRoom:0,blank:0,bytes:0,liveBytes:0})
  one.add('a',tile())
  // Room for half as many vertices and corners again, no more: the slack
  // is held in the arrays and again in the buffers on the card.
  assert.equal(one.stats().room,9000)
  assert.equal(one.stats().indexRoom,13500)
  assert.equal(one.stats().bytes,9000*15+13500*4)
  // Live alone, so a census can price the slack: bytes-liveBytes.
  assert.equal(one.stats().liveBytes,6000*15+9000*4)
  // A second tile past the room makes the store again at the same share
  // of everything live, and every corner still names a live vertex.
  one.add('b',tile())
  assert.equal(one.stats().room,18000)
  assert.equal(one.stats().vertices,12000)
  const index = one.mesh.geometry.index.array
  assert.equal(one.mesh.geometry.drawRange.count,18000)
  assert.ok(index.subarray(0,18000).every(v => v < 12000))
  assert.equal(Math.max(...index.subarray(9000,18000)),11999,'the second tile stands after the first')
})

test('the merged store keeps no per-tile corner copy: closing up reads the index itself',async () => {
  const {merged} = await import('../src/island/perf/merged.js')
  const {BufferGeometry,BufferAttribute,MeshBasicMaterial} = await import('three')
  // A tile whose every vertex stands at x=seed: what is drawn says whose
  // corners they are, in blocks. 1200 vertices, 3600 corners a tile.
  const tile = seed => {
    const g = new BufferGeometry()
    const p = new Float32Array(3*1200)
    for (let k = 0; k < 1200; k++) p[3*k] = seed
    g.setAttribute('position',new BufferAttribute(p,3))
    const index = new Uint32Array(3600)
    for (let k = 0; k < index.length; k++) index[k] = k%1200
    g.setIndex(new BufferAttribute(index,1))
    return g
  }
  const scene = new Set()
  const one = merged({material:new MeshBasicMaterial(),name:'walls',add:m => scene.add(m),remove:m => scene.delete(m)})
  const blocks = () => {
    const g = one.mesh.geometry, p = g.attributes.position.array, ix = g.index.array, out = []
    for (let k = 0; k < g.drawRange.count; k++) {
      const seed = p[3*ix[k]]
      if (out.at(-1)?.[0] === seed) out.at(-1)[1]++
      else out.push([seed,1])
    }
    return out
  }
  for (let k = 1; k <= 8; k++) one.add('t'+k,tile(k))
  assert.deepEqual(blocks(),[1,2,3,4,5,6,7,8].map(seed => [seed,3600]))
  // t2 leaves too little blank to close up; t9 takes its place in the
  // index, so the order tiles stand in is no longer the order they came.
  one.remove('t2')
  assert.equal(one.stats().blank,3600)
  one.add('t9',tile(9))
  assert.equal(one.stats().blank,0)
  // t3 and t4 leaving passes a fifth blank: the index closes up in
  // place, reading each tile's corners out of the index itself. t9,
  // standing where t2 stood, must survive being read after t5..t8 came.
  one.remove('t3')
  one.remove('t4')
  assert.equal(one.stats().blank,0)
  assert.deepEqual(blocks(),[1,9,5,6,7,8].map(seed => [seed,3600]))
  // A tile too large for the room makes the store again: vertices pack
  // up, corners move with them in the old index, all still draws.
  one.remove('t1')
  one.add('big',tile(10))
  for (let k = 11; k <= 30; k++) one.add('t'+k,tile(k))
  const seeds = blocks().filter(([,n]) => n === 3600).map(([seed]) => seed).sort((a,b) => a-b)
  assert.deepEqual(seeds,[5,6,7,8,9,...Array.from({length:21},(_,k) => 10+k)])
  assert.equal(one.stats().vertices,one.stats().tiles*1200)
  assert.ok(one.stats().liveBytes < one.stats().bytes)
})

test('a quay tile keeps only the sources it is re-added from',async () => {
  const {merged} = await import('../src/island/perf/merged.js')
  const {free} = await import('../src/render/free.js')
  const {readFileSync} = await import('node:fs')
  const {BufferGeometry,BufferAttribute,MeshBasicMaterial} = await import('three')
  const quad = x => {
    const g = new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(new Float32Array([x,0,0,x+1,0,0,x+1,1,0,x,1,0]),3))
    g.setIndex(new BufferAttribute(new Uint16Array([0,1,2,0,2,3]),1))
    return g
  }
  const scene = new Set()
  const one = merged({material:new MeshBasicMaterial(),name:'walk',add:m => scene.add(m),remove:m => scene.delete(m)})
  // As walk/rails/print are taken: copied into the store, then the tile's
  // own arrays let go. What is drawn is the store's copy, whole, and the
  // tile still leaves by its key alone.
  const once = quad(0)
  assert.equal(one.add('t',once),true)
  const live = one.stats().liveBytes
  for (const a of [once.index,...Object.values(once.attributes)]) free(a.array)
  assert.equal(once.attributes.position.array.length,0)
  assert.equal(once.index.array.length,0)
  assert.equal(one.stats().liveBytes,live)
  assert.deepEqual([...one.mesh.geometry.attributes.position.array.subarray(0,12)],[0,0,0,1,0,0,1,1,0,0,1,0])
  assert.deepEqual([...one.mesh.geometry.index.array.subarray(0,6)],[0,1,2,0,2,3])
  assert.equal(one.mesh.userData.dynamic,false)
  one.remove('t')
  assert.equal(one.stats().vertices,0)
  // As fixtures/detail are taken: the source stays, so a part let go for
  // distance is drawn again from it when the player comes back.
  const kept = quad(10)
  assert.equal(one.add('t#0',kept),true)
  one.remove('t#0')
  assert.equal(one.add('t#0',kept),true)
  assert.deepEqual([...one.mesh.geometry.index.array.subarray(0,6)],[0,1,2,0,2,3])
  // The island wires it so: walk/rails/print emptied and unreferenced at
  // their one add (a reshow cannot ask for them again), fixtures/detail
  // never emptied, and the tile's bytes counted before the letting go.
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(source,/for \(const name of \['walk','rails','print'\]\) if \(q\[name\]\) \{\s*quay\[name\]\.add\(tile\.key,q\[name\]\)\s*emptied\(q\[name\]\)\s*q\[name\] = null\s*\}/)
  assert.equal(source.match(/emptied\(/g)?.length,2,'the walls/roofs/road and the quay layers taken once, nothing re-added')
  assert.match(source,/for \(const name of \['walk','rails','print'\]\) quay\[name\]\.remove\(tile\.key\)/,'taken out by key alone when the tile leaves')
  assert.ok(source.indexOf('tile.bytes += bytesOf(part.geometry)') < source.indexOf('quays(tile,player)'),'counted before the sources are let go')
})

test('a close layer is sorted into ground squares that together draw every triangle',async () => {
  const {cells,cellFor,CELL,SQUARE} = await import('../src/island/perf/chunks.js')
  const {BufferGeometry,BufferAttribute} = await import('three')
  // Quads scattered over a 256 m tile, up to 60 m high.
  const n = 900, position = new Float32Array(12*n), index = new Uint16Array(6*n)
  let seed = 7
  const u = () => (seed = (seed*16807)%2147483647)/2147483647
  for (let q = 0; q < n; q++) {
    const x = u()*250, y = u()*60, z = u()*250
    position.set([x,y,z,x+2,y,z,x+2,y+3,z,x,y+3,z],12*q)
    index.set([4*q,4*q+1,4*q+2,4*q,4*q+2,4*q+3],6*q)
  }
  const g = new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(position,3))
  g.setIndex(new BufferAttribute(index,1))
  const before = Array.from(index)
  const triangles = a => { const out = []; for (let t = 0; t < a.length; t += 3) out.push(a[t]+','+a[t+1]+','+a[t+2]); return out.sort() }
  const c = cells(g,64)
  assert.equal(SQUARE,12)
  assert.equal(c.length/SQUARE,16,'a quarter of a tile a square')
  // The runs follow one another and cover the index; the triangles are the same, in another order.
  let at = 0
  for (let k = 0; k < c.length; k += SQUARE) {
    assert.equal(c[k],at)
    assert.equal(c[k+1]%3,0)
    at += c[k+1]
    // Every corner of the run lies inside the square's sphere.
    for (let i = c[k]; i < c[k]+c[k+1]; i++) {
      const v = 3*index[i]
      assert.ok(Math.hypot(position[v]-c[k+2],position[v+1]-c[k+3],position[v+2]-c[k+4]) <= c[k+5]+1e-3)
      // ... and over the ground it reports.
      assert.ok(position[v] >= c[k+6]-1e-3 && position[v] <= c[k+8]+1e-3 && position[v+2] >= c[k+7]-1e-3 && position[v+2] <= c[k+9]+1e-3)
    }
    assert.ok(c[k+5] < 75,'a square with its height, not the tile')
    assert.ok(c[k+8]-c[k+6] < 70 && c[k+9]-c[k+7] < 70,'64 m of ground and a quad over the edge')
  }
  assert.equal(at,index.length)
  assert.deepEqual(triangles(index),triangles(before))
  // Small layers stay whole.
  assert.equal(cells(g,64,5000),null)
  assert.equal(cells(g,0),null)
  assert.equal(cells(g,1000),null)
  assert.equal(CELL,64)
  // Each square knows its column and row, and its ground lies about them.
  for (let k = 0; k < c.length; k += SQUARE) {
    const [column,row] = [c[k+10],c[k+11]]
    assert.ok(Math.abs((c[k+6]+c[k+8])/2-(column+.5)*64) < 36 && Math.abs((c[k+7]+c[k+9])/2-(row+.5)*64) < 36)
  }
  // The ground a layer is judged in reach by, as before.
  assert.deepEqual([50,90,160,190,300,480,700,Infinity].map(r => cellFor(r)),[64,64,128,128,128,0,0,0])
  assert.deepEqual([200e3,140e3,139e3,6e3,5e3].map(n => cellFor(90,n)),[64,64,128,128,0])
  assert.deepEqual([200e3,20e3,19e3].map(n => cellFor(190,n)),[128,128,0])
  assert.deepEqual([200e3,50e3,49e3].map(n => cellFor(300,n)),[128,128,0])
  // Squares in nested blocks: the squares of each aligned two by two block,
  // and of each four by four, follow one another.
  for (const side of [2,4]) {
    const blocks = []
    for (let k = 0; k < c.length; k += SQUARE) {
      const b = Math.floor(c[k+10]/side)+','+Math.floor(c[k+11]/side)
      if (blocks.at(-1) !== b) blocks.push(b)
    }
    assert.equal(new Set(blocks).size,blocks.length,'blocks of '+side)
  }
})

test('a tile part comes with its close layers in squares, and the same triangles',async () => {
  const {buildTile} = await import('../src/island/build.js')
  const {SQUARE} = await import('../src/island/perf/chunks.js')
  const {encodeTile,decodeTile} = await import('../src/island/format.js')
  const {PREWAR} = await import('../src/island/classify.js')
  const rect = (x,z,w,d) => [x,z,x+w,z,x+w,z+d,x,z+d]
  const lots = []
  for (let k = 0; k < 36; k++) lots.push({id:k+1,bin:k+1,height:40,floors:12,year:1925,family:PREWAR,cls:'D4',rings:[rect(6+41*(k%6),6+41*Math.floor(k/6),34,30)]})
  const tile = () => { const b = encodeTile(0,0,lots); return decodeTile(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)) }
  const bands = [{name:'all',from:null}]
  const whole = buildTile(tile(),bands,{detail:'fine',squares:false}), cut = buildTile(tile(),bands,{detail:'fine'})
  assert.ok(whole.layers.every(l => !l.cells))
  assert.ok(cut.layers.some(l => l.cells && l.cells.length/SQUARE > 1),'a layer in squares')
  cut.layers.forEach((l,k) => {
    assert.equal(l.geometry.index.count,whole.layers[k].geometry.index.count)
    if (l.cells) {
      let total = 0
      for (let c = 0; c < l.cells.length; c += SQUARE) total += l.cells[c+1]
      assert.equal(total,l.geometry.index.count)
    }
  })
})

test('a detail material ends at its reach, and others are left alone',async () => {
  const {fading,FADE} = await import('../src/island/perf/fade.js')
  const surface = () => ({uniforms:{},fragmentShader:'uniform float time;\nvarying vec3 vPoint;\nvoid main(){\n  vec3 p = vPoint;\n}'})
  const m = surface()
  const eye = fading(m,190)
  assert.equal(eye.z,190)
  assert.equal(m.uniforms.islandReach.value,eye)
  assert.match(m.fragmentShader,/^uniform vec3 islandReach;/)
  // The cut is the first thing the shader does, and reads the distance in the ground plane.
  assert.match(m.fragmentShader,/void main\(\)\{\{float islandAway=length\(vPoint\.xz-islandReach\.xy\)/)
  // Whole to the reach, thinning over the metres of the fade past it.
  assert.ok(m.fragmentShader.includes('if(islandAway>islandReach.z){') && m.fragmentShader.includes('(islandAway-islandReach.z)/'+FADE+'.'))
  assert.equal(m.fragmentShader.split('discard').length,2)
  assert.equal(m.needsUpdate,true)
  // A layer always there, or a shader that is not the surface shader, is not touched.
  const whole = surface(), other = {uniforms:{},fragmentShader:'void main() { gl_FragColor = vec4(1.); }'}
  assert.equal(fading(whole,Infinity),null)
  assert.equal(fading(other,190),null)
  assert.equal(whole.fragmentShader,surface().fragmentShader)
  assert.deepEqual(other.uniforms,{})
})

test('given a time, the props are sorted a kind at a time: the kinds whose tiles changed first, the rest in a round',async () => {
  const {pools,STEP} = await import('../src/island/perf/pool.js')
  const {BoxGeometry,MeshBasicMaterial} = await import('three')
  const scene = new Set(), material = new MeshBasicMaterial(), geometry = new BoxGeometry(1,1,1)
  const p = pools({scene:{add:m => scene.add(m),remove:m => scene.delete(m)},model:name => name === 'ghost' ? null : {geometry,material,reach:100,shadow:false}})
  const at = (x,z) => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; m[12] = x; m[14] = z; return m }
  const count = name => { const m = [...scene].find(m => m.name.endsWith(name)); return m?.visible ? m.count : 0 }
  assert.equal(p.takes('ghost'),false)
  for (const name of ['a','b','c']) p.add('t',name,at(0,0),null)
  assert.equal(p.unsettled,true)
  // No time at all: one kind a call.
  assert.equal(p.update(0,0,0),true)
  assert.deepEqual(['a','b','c'].map(count),[1,0,0])
  assert.equal(p.update(0,0,0),true)
  assert.equal(p.update(0,0,0),true)
  assert.deepEqual(['a','b','c'].map(count),[1,1,1])
  assert.equal(p.unsettled,false)
  assert.equal(p.update(0,0,0),false)
  // A step away every kind is due; a tile that changed one kind puts that kind first.
  p.add('u','c',at(STEP,0),null)
  assert.equal(p.update(STEP,0,0),true)
  assert.deepEqual(['a','b','c'].map(count),[1,1,2])
  assert.equal(p.unsettled,false)
  // Out of reach of the first tile's props: each kind lets them go in its turn, none passed over.
  assert.equal(p.update(STEP+200,0,0),true)
  assert.equal(p.update(STEP+200,0,0),true)
  assert.equal(p.update(STEP+200,0,0),true)
  assert.equal(p.update(STEP+200,0,0),false)
  assert.deepEqual(['a','b','c'].map(count),[1,1,1].map(() => 0))
  // With no time given, all at once, as before.
  assert.equal(p.update(0,0),true)
  assert.deepEqual(['a','b','c'].map(count),[1,1,2])
})

test('a tile whose build is rejected is asked again once, and failing again ends solid from its far boxes',async () => {
  const {sure,settled,RETRIES} = await import('../src/island/perf/sure.js')
  const {farSolids} = await import('../src/island/perf/solid.js')
  const {encodeFar,decodeFar} = await import('../src/island/format.js')
  const {heightAt} = await import('../src/island/scale.js')
  const {PREWAR} = await import('../src/island/classify.js')
  const {STREET} = await import('../src/island/farCity.js')
  // Two buildings on tile (1,2), cell 53 of this grid, and one on the tile beside it.
  const grid = {i0:-2,j0:-3,cols:10}, bands = [{from:-1e9}]
  const square = (x,z,w) => [x,z,x+w,z,x+w,z+w,x,z+w]
  const written = encodeFar([4000,0],[
    {id:1,bin:11,height:120,family:PREWAR,floors:30,ring:square(300,600,40),tile:53},
    {id:2,bin:12,height:30,family:PREWAR,floors:8,ring:square(400,700,20),tile:53},
    {id:3,bin:13,height:50,family:PREWAR,floors:12,ring:square(600,600,30),tile:54}])
  const far = decodeFar(written.buffer.slice(written.byteOffset,written.byteOffset+written.byteLength))
  // The page's side, with a build that is always rejected.
  const tiles = new Map(), log = [], colliders = new Map()
  let builds = 0, asked = 0
  const keep = sure({
    build:() => { builds++; return Promise.reject(new Error('no such tile\n  at fetch')) },
    boxes:tile => { asked++; return Promise.resolve(farSolids(far,grid,bands,tile.i,tile.j)) },
    live:tile => tiles.get(tile.key) === tile,
    arrived:() => assert.fail('nothing arrived'),
    solid:(tile,shapes) => colliders.set(tile.key,shapes),
    log:text => log.push(text)})
  const settle = async () => { for (let k = 0; k < 20; k++) await null }
  const tile = {i:1,j:2,key:'1,2'}
  tiles.set(tile.key,tile)
  keep.ask(tile)
  assert.equal(tile.state,'loading')
  assert.ok(!settled(tile))
  await settle()
  assert.equal(RETRIES,1)
  assert.equal(builds,2,'asked again once')
  assert.equal(asked,1)
  assert.equal(tile.state,'solid')
  assert.ok(settled(tile))
  assert.equal(log.length,2)
  assert.match(log[0],/1,2 could not be built \(no such tile\): asked again/)
  assert.match(log[1],/1,2 could not be built \(no such tile\): drawn far, solid from \d+ far boxes/)
  // Its buildings are solid from the street to their tops; the tile beside it is not its business.
  const shapes = colliders.get('1,2')
  assert.ok(shapes.length >= 14 && shapes.length%7 === 0)
  const solidAt = (x,y,z) => {
    for (let k = 0; k < shapes.length; k += 7) {
      const [bx,by,bz,w,h,d,yaw] = shapes.subarray(k,k+7)
      assert.ok(Math.abs(yaw) < 1e-6,'square to the axes')
      if (Math.abs(x-bx) <= w/2 && Math.abs(y-by) <= h/2 && Math.abs(z-bz) <= d/2) return true
    }
    return false
  }
  const top = (real,x,z) => STREET+heightAt(real,x,z)
  for (const [x,z,w,real] of [[300,600,40,120],[400,700,20,30]]) {
    for (const y of [STREET+1,STREET+10,top(real,x,z)-1]) assert.ok(solidAt(x+w/2,y,z+w/2),`solid at ${x} ${y} ${z}`)
    assert.ok(solidAt(x+1.5,STREET+2,z+1.5) && solidAt(x+w-1.5,STREET+2,z+w-1.5),'to its corners at the street')
    assert.ok(!solidAt(x+w/2,top(real,x,z)+2,z+w/2),'not above its top')
  }
  assert.ok(!solidAt(615,STREET+5,615),'the tile beside it')
  assert.ok(!solidAt(370,STREET+5,660),'the street between them')
  assert.equal(farSolids(far,grid,bands,5,5).length,0)

  // A build that fails once and then comes back arrives as any other.
  let turn = 0
  const arrivals = []
  const lucky = sure({
    build:() => turn++ ? Promise.resolve('data') : Promise.reject(new Error('once')),
    boxes:() => assert.fail('no boxes asked'),
    live:t => tiles.get(t.key) === t,
    arrived:(t,data) => { t.state = 'arrived'; arrivals.push(data) },
    solid:() => assert.fail('not solid'),
    log:text => log.push(text)})
  const second = {i:3,j:3,key:'3,3'}
  tiles.set(second.key,second)
  lucky.ask(second)
  await settle()
  assert.deepEqual(arrivals,['data'])
  assert.equal(second.state,'arrived')
  assert.equal(log.length,3)

  // A tile let go while it was asked is left alone, whatever comes back.
  const gone = {i:4,j:4,key:'4,4'}
  tiles.set(gone.key,gone)
  keep.ask(gone)
  tiles.delete(gone.key)
  await settle()
  assert.equal(builds,3)
  assert.equal(asked,1)
  assert.equal(gone.state,'loading')
  assert.ok(!colliders.has('4,4'))

  // With no far boxes either, the tile is marked and the failure told.
  const bare = sure({
    build:() => Promise.reject('down'),
    boxes:() => Promise.reject(new Error('no far file')),
    live:() => true,arrived:() => {},solid:() => assert.fail('not solid'),log:text => log.push(text)})
  const last = {i:6,j:6,key:'6,6'}
  bare.ask(last)
  await settle()
  assert.equal(last.state,'failed')
  assert.ok(settled(last))
  assert.match(log.at(-1),/6,6 could not be built \(down\) and has no far boxes \(no far file\): it is not solid/)
  // A build that came back but could not be put in the scene counts as a failure too.
  const spoiled = {i:7,j:7,key:'7,7',failures:1}
  tiles.set(spoiled.key,spoiled)
  keep.failed(spoiled,new Error('bad parcel'))
  await settle()
  assert.equal(spoiled.state,'solid')
})

test('scenery sorted by its squares keeps its bounds once its arrays have gone to the card',async () => {
  // The shadow bake asks for them after that.
  const {BufferGeometry,BufferAttribute,Mesh,MeshBasicMaterial} = await import('three')
  const {chunk,cells,FAR} = await import('../src/island/perf/chunks.js')
  const p = []
  for (const x of [0,3000,6000]) p.push(x,0,0,x+10,0,0,x,0,10)
  const plain = new BufferGeometry()
  plain.setAttribute('position',new BufferAttribute(new Float32Array(p),3))
  plain.setIndex([0,1,2,3,4,5,6,7,8])
  plain.computeBoundingSphere()
  const {center,radius} = plain.boundingSphere
  // Sorted here, or come sorted from a worker, with its bounds or without.
  for (const given of [false,true]) for (const sorted of [false,true]) {
    const g = plain.clone(), mesh = new Mesh(g,new MeshBasicMaterial())
    if (!given) g.boundingSphere = null
    if (sorted) mesh.userData.sorted = cells(g,FAR,0)
    assert.equal(chunk(mesh,{triangles:1,margin:60,free:true,runs:{multi:true,attach() {}}}),3)
    for (const a of [g.index,g.attributes.position]) { a.onUploadCallback(); assert.equal(a.array,null) }
    // With the metres its material may move a vertex by, as a square has.
    assert.ok(g.boundingSphere,'given '+given+', sorted '+sorted)
    assert.ok(g.boundingSphere.center.distanceTo(center) < 1e-3 && Math.abs(g.boundingSphere.radius-radius-60) < 1e-3)
  }
})

test('drawn plain, the wide scenery is cut as before: the same squares, together every triangle once',async () => {
  const {chunk,cells,FAR} = await import('../src/island/perf/chunks.js')
  const {BufferGeometry,BufferAttribute,Mesh,MeshBasicMaterial,Group} = await import('three')
  // Two rows of quads 600 m apart across 9 km, each its own colour.
  const p = [], c = [], idx = []
  let v = 0
  for (let q = 0; q < 30; q++) for (const z of [0,600]) {
    const x = q*300
    p.push(x,0,z,x+10,0,z,x+10,5,z,x,5,z)
    for (let k = 0; k < 4; k++) c.push(q,z/600,k)
    idx.push(v,v+1,v+2,v,v+2,v+3)
    v += 4
  }
  const make = () => {
    const g = new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(new Float32Array(p),3))
    g.setAttribute('color',new BufferAttribute(new Uint8Array(c),3,true))
    g.setIndex(new BufferAttribute(new Uint16Array(idx),1))
    return new Mesh(g,new MeshBasicMaterial())
  }
  // Each triangle as the words of its three corners, position and colour.
  const corner = (g,i) => [...g.attributes.position.array.slice(3*i,3*i+3),...g.attributes.color.array.slice(3*i,3*i+3)].join(' ')
  const triangles = g => { const t = [], a = g.index.array; for (let k = 0; k < a.length; k += 3) t.push([0,1,2].map(j => corner(g,a[k+j])).join('|')); return t }
  const all = triangles(make().geometry).sort()
  const opts = {size:2500,triangles:8,each:6,margin:60,free:true}
  // Cut as it was before any runs (no runs given), and as a page that draws
  // it plain cuts it (none), in a scene or as it arrives (sorted by its
  // worker): the same squares, in the same order.
  const before = make(), plain = make(), arrived = make()
  chunk(new Group().add(before),opts)
  chunk(new Group().add(plain),{...opts,runs:null})
  arrived.userData.sorted = cells(arrived.geometry,FAR,0)
  chunk(arrived,{...opts,runs:null})
  assert.ok(before.children.length > 1)
  assert.deepEqual(plain.children.map(m => Array.from(m.geometry.index.array)),before.children.map(m => Array.from(m.geometry.index.array)))
  assert.deepEqual(plain.children.map(m => Array.from(m.geometry.attributes.position.array)),before.children.map(m => Array.from(m.geometry.attributes.position.array)))
  for (const mesh of [before,plain,arrived]) {
    assert.equal(mesh.material.visible,false)
    assert.equal(mesh.onBeforeRender,Mesh.prototype.onBeforeRender,'no runs hook')
    assert.deepEqual(mesh.children.flatMap(m => triangles(m.geometry)).sort(),all)
  }
  // The squares the one that arrived sorted makes hold the same triangles as before.
  assert.deepEqual(arrived.children.map(m => triangles(m.geometry).sort()),before.children.map(m => triangles(m.geometry).sort()))
})

test('drawn plain, the far shores are not cut on arrival, nor sorted by square: drawn whole, as they were',async () => {
  const {shores} = await import('../src/island/water/shores.js')
  const {BufferGeometry,BufferAttribute,MeshBasicMaterial,Group} = await import('three')
  const geometry = () => {
    const g = new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0,10,0,0,10,5,0,0,5,0]),3))
    g.setIndex(new BufferAttribute(new Uint16Array([0,1,2,0,2,3]),1))
    return g
  }
  const p = shores()
  const arrive = async cut => {
    const asked = [], cuts = [], scene = new Group()
    const tier = {walls:new MeshBasicMaterial(),decks:new MeshBasicMaterial(),cell:0,cut:cut ? mesh => cuts.push(mesh) : null}
    // The worker sorts by square only when not asked to leave them plain.
    const build = async message => {
      asked.push(message)
      const r = {walls:geometry(),decks:geometry()}
      if (!message.plain) { r.wallCells = [[0,0,6]]; r.deckCells = [[0,0,6]] }
      return r
    }
    assert.deepEqual(p.meshes({scene},{tier,build}),[])
    await new Promise(r => setTimeout(r,0))
    return {asked,cuts,meshes:scene.children}
  }
  const plain = await arrive(false)
  assert.equal(plain.asked.length,1)
  assert.equal(plain.asked[0].plain,true,'asked as built, not sorted')
  assert.deepEqual(plain.meshes.map(m => m.name),['Far shores · walls','Far shores · roofs'])
  for (const mesh of plain.meshes) {
    assert.equal(mesh.children.length,0,'not cut')
    assert.equal(mesh.material.visible,true,'drawn whole')
    assert.equal(mesh.userData.sorted,undefined)
    assert.deepEqual(Array.from(mesh.geometry.index.array),[0,1,2,0,2,3])
  }
  // By runs, sorted in the worker and cut as they arrive.
  const runs = await arrive(true)
  assert.equal(runs.asked[0].plain,undefined)
  assert.deepEqual(runs.cuts,runs.meshes)
  assert.ok(runs.meshes.every(m => m.userData.sorted))
})

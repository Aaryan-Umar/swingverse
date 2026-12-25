import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// The sky paintings are mirror-folded round the horizon: u advances two
// sheets per revolution, so the atan branch cut and every fold are
// continuous and no edge column is ever clamped into smeared bands.
test('sky sheet mapping is periodic and continuous at the branch cut', () => {
  const src = readFileSync(new URL('../src/render/sky.js',import.meta.url),'utf8')
  assert.ok(src.includes('foldSheet(.414+arc*.31831'))
  assert.ok(src.includes('foldSheet(.445+skyway*.31831'))
  assert.ok(!/u0=.414+arc\*.229|.445+.224\*skyway/.test(src),'no clamped overshoot mapping')
  const fold = u => Math.abs(((u*.5+.5)%1+1)%1*2-1)
  for (const centre of [.414,.445]) {
    const at = arc => fold(centre+arc/Math.PI)
    assert.ok(Math.abs(at(Math.PI)-at(-Math.PI)) < 1e-9,'branch cut meets')
    for (let i=0;i<720;i++) {
      const a = -Math.PI+i/720*2*Math.PI, b = a+2*Math.PI/720
      assert.ok(Math.abs(at(b)-at(a)) < .01,'no jump at '+a)
      assert.ok(at(a) >= 0 && at(a) <= 1,'inside the sheet')
    }
  }
})

// In Real the road is only as wet as the weather made it; comic keeps
// the painted wet dusk. Markings take less of the mirror than asphalt.
test('road glaze gates wetness by weather in Real only', async () => {
  const {roadGlaze} = await import('../src/world/street/rain.js')
  assert.ok(roadGlaze.includes('weather.w*1.2+weather.x*.4'))
  assert.ok(roadGlaze.includes('paintMask'))
  assert.ok(roadGlaze.includes('realSky'))
})

// Streets that truly end at the city edge get end caps beyond the
// traffic's wrap point, and the sheet is complete to the traffic
// network's extent: horizon avenues each side, the eastern edge
// avenue through the annex, no hole in the south-east quadrant.
test('grid plan caps every street end beyond the traffic wrap', async () => {
  const {gridPlan,atlas} = await import('../src/world/street/paving.js')
  const {annex,avenue} = await import('../src/world/street/map.js')
  const {traffic} = await import('../src/world/street/fleet.js')
  const plan = gridPlan({borough:true})
  assert.ok(plan.caps.length > 60,'caps: '+plan.caps.length)
  const south = plan.caps.filter(c => c.dz === 1)
  assert.equal(south.length,26,'one per avenue, horizon pair included')
  assert.ok(south.every(c => c.z === annex.bottom+64),
    'south caps past the wrap point, none mid-city')
  for (const cap of plan.caps) assert.ok(cap.width >= 12 && cap.width <= 18)
  assert.equal(gridPlan({borough:false}).caps.length,0)
  // No hole: tiles and blanks cover the whole paved rectangle.
  const rects = []
  for (const t of plan.tiles) {
    const w = atlas[t.key][2], dx = Math.round(Math.sin(t.yaw)),
      dz = Math.round(Math.cos(t.yaw))
    const x1 = t.x+dx*t.d, z1 = t.z+dz*t.d
    const px = Math.abs(dz)*w/2, pz = Math.abs(dx)*w/2
    rects.push([Math.min(t.x,x1)-px,Math.max(t.x,x1)+px,
      Math.min(t.z,z1)-pz,Math.max(t.z,z1)+pz])
  }
  for (const b of plan.blanks) rects.push(b)
  for (let x = -1059;x < 1090;x += 7) for (let z = -195;z < 1788;z += 7)
    assert.ok(rects.some(r => x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3]),
      `hole at ${x},${z}`)
  // Every car stands on the sheet, and inside the caps, all cycle.
  const {cars,positions} = traffic(true)
  const out = new Float32Array(cars.length*4), active = []
  const road = rects.slice(0,plan.tiles.length)
  for (let t = 0;t < 30;t += 2.5) {
    positions(out,t,null,null,null,{x:0,z:700},3000,active)
    for (const id of active) {
      const x = out[4*id], z = out[4*id+1]
      assert.ok(x > -1060 && x < 1090 && z > -196 && z < annex.bottom+64,
        `car ${id} past a cap at ${x},${z}`)
      assert.ok(road.some(r => x >= r[0]-.01 && x <= r[1]+.01 &&
        z >= r[2]-.01 && z <= r[3]+.01),`car ${id} off road at ${x},${z}`)
    }
  }
  assert.equal(avenue(13),1037)
})

// Lamps stagger across the street; name blades on two posts a junction.
test('lamps stagger and nameplates thin out', async () => {
  const {faces,signalJunctions} = await import('../src/island/road/posts.js')
  const {Instances} = await import('../src/island/dress/common.js')
  const plan = {streets:[{cls:1}],edges:[
    {k:0,j:0,x:50,z:0,yaw:0,length:100,face:'S',street:0,outer:true,borough:true},
    {k:0,j:0,x:50,z:20,yaw:Math.PI,length:100,face:'N',street:0,outer:true,borough:true}]}
  const f = faces(plan,[0,-10,256,40])
  assert.equal(f[0].lamps.length,2)
  assert.equal(f[1].lamps.length,3)
  for (const a of f[0].lamps)
    assert.ok(f[1].lamps.every(b => Math.abs(a-b) > 6),'no lamp pairs: '+a)
  const way = (ux,uz,end) => ({ux,uz,half:8,end,segment:{oneway:0}})
  const node = {x:0,z:0,phase:[0,0],
    ways:[way(0,1,0),way(0,-1,1),way(1,0,0),way(-1,0,1)]}
  const out = {signal:new Instances(),nameplate:new Instances()}
  signalJunctions([node],-19.2,() => .5,out)
  assert.equal(out.signal.count,4,'a head a way stays')
  assert.equal(out.nameplate.count,2,'blades on two diagonal posts')
})

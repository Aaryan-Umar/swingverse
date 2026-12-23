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

// Streets that truly end at the city edge get end caps; avenues the
// annex carries on are capped at the annex's far end, not mid-city.
test('grid plan caps every street end at the city edge', async () => {
  const {gridPlan} = await import('../src/world/street/paving.js')
  const {annex,grid} = await import('../src/world/street/map.js')
  const plan = gridPlan({borough:true})
  assert.ok(plan.caps.length > 60,'caps: '+plan.caps.length)
  const south = plan.caps.filter(c => c.dz === 1)
  assert.equal(south.length,24,'one per avenue')
  assert.equal(south.filter(c => c.z === annex.bottom).length,23)
  assert.equal(south.filter(c => c.z === grid(true).bottom).length,1,
    'only the avenue the annex does not carry stops at the old edge')
  for (const cap of plan.caps) assert.ok(cap.width >= 12 && cap.width <= 18)
  assert.equal(gridPlan({borough:false}).caps.length,0)
})

// Lamps stagger across the street; name blades on two posts a junction.
test('lamps stagger and nameplates thin out', async () => {
  const {faces,signalJunctions} = await import('../src/island/road/posts.js')
  const {Instances} = await import('../src/island/dress/common.js')
  const plan = {streets:[{cls:1}],edges:[
    {k:0,j:0,x:50,z:0,yaw:0,length:100,face:'S',street:0,outer:true,borough:true},
    {k:0,j:0,x:50,z:20,yaw:Math.PI,length:100,face:'N',street:0,outer:true,borough:true}]}
  const f = faces(plan,[0,-10,256,40])
  assert.equal(f[0].lamps.length,3)
  assert.equal(f[1].lamps.length,4)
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

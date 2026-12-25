import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {raised} from '../src/island/look/index.js'
import {glowList,followGlow} from '../src/island/look/glow.js'
import {islandPlan,AREA} from '../src/island/look/plan.js'

const sun = () => new Vector3(.26,.225,-.94).normalize()

test('a shadow sun can stand a given bearing off the cross streets, on the sun side', () => {
  const along = raised(sun(),30,true), zero = raised(sun(),30,false,0)
  assert.ok(along.distanceTo(zero) < 1e-12)
  const v = raised(sun(),30,false,8)
  assert.ok(Math.abs(Math.atan2(v.x,-v.z)*180/Math.PI-8) < 1e-9)
  assert.ok(Math.abs(Math.asin(v.y)*180/Math.PI-30) < 1e-9)
})

test('the glow list gives back the glows that reach a box', () => {
  const list = glowList()
  for (let i = 0; i < 300; i++) list.add(i*100,0,0,10,0xffffff,1)
  assert.equal(list.size,300)
  const near = [...list.near(0,0,1000,1000)].map(g => g[0])
  assert.deepEqual(near,Array.from({length:11},(_,i) => i*100))
})

function fakeStage() {
  const painted = [], centres = [], ticks = []
  const map = {userData:{},needsUpdate:false,version:1}
  const ctx = {
    u:{boroughLight:{value:map}},
    glow:(...a) => painted.push(a),
    glowCentre:(x,z) => { centres.push([x,z]); painted.length = 0 },
    lightOrigin(origin) { this.origin = origin },
    tick:fn => ticks.push(fn)
  }
  return {ctx,map,painted,centres,run:(t,x,z) => ticks.forEach(f => f(t,1/30,null,{x,z}))}
}

test('the light volume keeps every glow and follows the player', () => {
  const s = fakeStage()
  const follow = followGlow(s.ctx,{reach:200,every:1})
  assert.ok(follow && s.map.userData.dynamic)
  assert.equal(s.ctx.origin.value.x,12)
  s.ctx.glow(5000,-20,0,17,0xffbb7f,.9)
  s.ctx.glow(0,-20,0,17,0xffbb7f,.9)
  assert.equal(s.painted.length,1)
  s.run(1,4900,0)
  assert.deepEqual(s.centres,[[4900,0]])
  assert.equal(s.ctx.origin.value.x,4900)
  assert.deepEqual(s.painted.map(g => g[0]),[5000])
  assert.ok(s.map.needsUpdate)
  s.map.needsUpdate = false
  s.run(1.1,4950,0)
  assert.equal(s.centres.length,1)
  assert.ok(!s.map.needsUpdate)
})

test('the night plan covers the island and its centre and size map it to the texture', () => {
  const p = islandPlan()
  const {width,height} = p.map.image
  assert.equal(width*12.5,p.size[0])
  assert.equal(height*12.5,p.size[1])
  const uv = (x,z) => [.5+(x-p.centre[0])/p.size[0],.5+(z-p.centre[1])/p.size[1]]
  const a = uv(AREA.x0,AREA.z0), b = uv(AREA.x1,AREA.z1)
  for (const v of [...a,...b]) assert.ok(Math.abs(v-Math.round(v)) < 1e-3)
  // The theatre district is lit, the middle of the park is dark.
  const at = (x,z) => {
    const [u,v] = uv(x,z), i = (Math.floor(v*height)*width+Math.floor(u*width))*4
    return p.map.image.data[i]+p.map.image.data[i+1]+p.map.image.data[i+2]
  }
  assert.ok(at(900,-430) > 200)
  assert.ok(at(4000,-350) < at(900,-430)/4)
})


import {spills,SPILL} from '../src/island/look/lights.js'
import {wallFinish,CHROMA} from '../src/island/look/walls.js'

test('about a third of the lit shopfront bays throw shop light, each in its own colour', () => {
  const bays = []
  for (let i = 0; i < 600; i++) bays.push(i*7.3,-19.05,(i%13)*11,Math.PI/2,5,1,.78,.5)
  const s = spills(new Float32Array(bays))
  const n = s.length/4
  assert.ok(Math.abs(n/600-SPILL) < .06)
  assert.equal(s[3],255<<16|199<<8|128)
  assert.deepEqual(spills(new Float32Array(bays)),s)
  assert.deepEqual(spills(undefined),[])
})

test('the walls are pushed from grey, glass left alone', () => {
  assert.ok(CHROMA > 1)
  assert.match(wallFinish(),/strength\*\(1\.-glass\)/)
  assert.equal(wallFinish(1,1),'')
})

import {lawnGlaze} from '../src/island/look/road.js'
import {kinds} from '../src/island/build.js'
test('the lawn glaze is kept to lawn at street level', () => {
  assert.ok(lawnGlaze.includes(`k==${kinds.leaf} && N.y>.9 && p.y<-18.`))
})

import {pavingGlaze,paveFinish} from '../src/island/look/paving.js'
test('the paving glaze keeps to stone tops at pavement height', () => {
  assert.ok(pavingGlaze.includes(`k==${kinds.stone} && N.y>.9 && p.y>-19.21 && p.y<-18.9`))
  assert.ok(!/PAVE_/.test(paveFinish()))
})

import {pave} from '../src/island/plazas.js'
test('the plazas are laid facing up, as the layer winds a quad', () => {
  const tris = []
  const layer = {quad:(a,b,c,d) => tris.push([a,c,b],[a,d,c])}
  pave(layer,[{x0:0,z0:0,x1:10,z1:0,nx:0,nz:1,from:5,to:12}],-19.2)
  const [a,b,c] = tris[0]
  const u = [b[0]-a[0],b[1]-a[1],b[2]-a[2]], v = [c[0]-a[0],c[1]-a[1],c[2]-a[2]]
  assert.ok(u[2]*v[0]-u[0]*v[2] > 0)
})

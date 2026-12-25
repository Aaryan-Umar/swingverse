import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {shadows} from '../src/player/shade.js'
import {simpler,shade} from '../src/player/simplify.js'

// A dense sphere, as dense as a figure's skin.
const figure = () => new T.Mesh(new T.SphereGeometry(900,160,120))

test('the figure\'s shadow index is about a third of its triangles, on the same vertices',async()=>{
  const g = figure().geometry, n = g.getAttribute('position').count
  const index = await simpler(g.index.array,g.getAttribute('position').array)
  assert.ok(index.length/3 < g.index.count/3*(shade.share+.1) && index.length/3 > g.index.count/3*.2,String(index.length/3))
  assert.ok(index.every(v => v < n))
})

test('a figure casts from a shadow geometry of its own, lighter only once play has begun',async()=>{
  const jobs = []
  const shades = shadows({work:(index,position) => { jobs.push(index.length); return simpler(index,position) }})
  const m = figure(), g = m.geometry, full = g.index.count
  assert.equal(shades.add(m),null,'waits for play')
  const s = m.userData.shadow
  // The same vertices and attributes, no copies; the figure's own index until then.
  for (const name of Object.keys(g.attributes)) assert.equal(s.getAttribute(name),g.getAttribute(name))
  assert.equal(s.index,g.index)
  assert.equal(jobs.length,0)
  await shades.begin()
  assert.equal(jobs.length,1)
  assert.ok(s.index.count < full*.5 && s.index !== g.index)
  assert.equal(g.index.count,full,'the figure in the picture is untouched')
  // A figure made later, as when the player changes character, is lightened at once.
  const later = figure()
  await shades.add(later)
  assert.ok(later.userData.shadow.index.count < full*.5)
  // A job that fails leaves the figure's own index.
  const failing = shadows({work:() => Promise.reject(new Error('no worker'))})
  const third = figure()
  const warn = console.warn
  console.warn = () => {}
  try { failing.add(third); await failing.begin() } finally { console.warn = warn }
  assert.equal(third.userData.shadow.index,third.geometry.index)
})

test('non-indexed shell geometry does not crash shadow begin',async()=>{
  const shades = shadows({work:() => Promise.reject(new Error('must not run'))})
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0],3))
  const mesh = new T.Mesh(geometry)
  shades.add(mesh)
  await shades.begin()
  assert.equal(mesh.userData.shadow.index,null)
})

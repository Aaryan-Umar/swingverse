import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {lightRig,rigLight,RIG_COUNTS} from '../src/render/light-rig.js'
import {freezeStatic} from '../src/render/static.js'
import {bodyLean} from '../src/world/street/fleet.js'
import {driverGlance} from '../src/island/traffic/own-cars-view.js'
import {detachRoots} from '../src/perf.js'

const counts=scene=>{
  const out={hemi:0,dir:0,point:0,spot:0}
  scene.traverse(o=>{
    if(o.isHemisphereLight)out.hemi++
    else if(o.isDirectionalLight)out.dir++
    else if(o.isPointLight)out.point++
    else if(o.isSpotLight)out.spot++
  })
  return out
}

test('rig holds the final light counts, dark, from creation',()=>{
  const scene=new T.Scene()
  const rig=lightRig(scene)
  assert.deepEqual(counts(scene),RIG_COUNTS)
  scene.traverse(o=>{if(o.isLight)assert.equal(o.intensity,0)})
  assert.deepEqual(rig.claimed,{hemi:0,dir:0,point:0,spot:0})
})

test('claims configure and reparent without changing the count',()=>{
  const scene=new T.Scene()
  const rig=lightRig(scene)
  const ctx={rig}
  const root=new T.Group(); root.position.set(10,0,-4); scene.add(root)
  // The expansion's claim pattern: subway 10 + interiors 6 + train 2 +
  // entrances 5 points, train 2 + helicopter 1 spots, 2 hemi, 1 sun.
  for(let i=0;i<23;i++){
    const light=rigLight(ctx,'point',()=>new T.PointLight(),l=>{
      l.color.set(0xffe6c0); l.intensity=0; l.distance=50; l.decay=1.6 })
    root.add(light)
    assert.equal(light.distance,50)
  }
  for(let i=0;i<3;i++)root.add(rigLight(ctx,'spot',()=>new T.SpotLight()))
  for(let i=0;i<2;i++)root.add(rigLight(ctx,'hemi',()=>new T.HemisphereLight()))
  root.add(rigLight(ctx,'dir',()=>new T.DirectionalLight()))
  assert.deepEqual(counts(scene),RIG_COUNTS)
  assert.deepEqual(rig.claimed,RIG_COUNTS)
  // Past the rig, and without one, the fallback builds as before.
  const extra=rigLight(ctx,'point',()=>new T.PointLight(0xff0000,2))
  assert.equal(extra.intensity,2)
  const bare=rigLight(null,'spot',()=>new T.SpotLight(0x00ff00,3))
  assert.equal(bare.intensity,3)
})

test('freezeStatic freezes built locals, root and animated parts stay live',()=>{
  const root=new T.Group()
  const shell=new T.Group(); shell.position.set(1,2,3)
  const mesh=new T.Mesh(new T.BoxGeometry(1,1,1)); mesh.position.set(0,1,0)
  shell.add(mesh)
  const rotor=new T.Group(); rotor.userData.dynamic=true
  const blade=new T.Mesh(new T.BoxGeometry(2,.1,.2)); rotor.add(blade)
  const body=new T.SkinnedMesh(new T.BoxGeometry(1,1,1))
  const sprite=new T.Sprite()
  root.add(shell,rotor,body,sprite)
  const frozen=freezeStatic(root)
  assert.equal(frozen,2) // shell + mesh
  assert.equal(root.matrixAutoUpdate,true)
  assert.equal(shell.matrixAutoUpdate,false)
  assert.equal(mesh.matrixAutoUpdate,false)
  assert.equal(rotor.matrixAutoUpdate,true)
  assert.equal(blade.matrixAutoUpdate,true)
  assert.equal(body.matrixAutoUpdate,true)
  assert.equal(sprite.matrixAutoUpdate,true)
  // Placing the root still carries the frozen subtree.
  root.position.set(10,0,0)
  root.updateMatrixWorld(true)
  const at=new T.Vector3().setFromMatrixPosition(mesh.matrixWorld)
  assert.deepEqual(at.toArray(),[11,3,3])
  // A later arrival under a frozen group settles on re-freeze.
  const late=new T.Mesh(new T.BoxGeometry(1,1,1)); late.position.set(0,0,5)
  shell.add(late)
  freezeStatic(root)
  assert.equal(late.matrixAutoUpdate,false)
  const lateAt=new T.Vector3().setFromMatrixPosition(late.matrixWorld)
  assert.deepEqual(lateAt.toArray(),[11,2,8])
})

test('body lean: dive under braking, squat away, roll out of corners',()=>{
  assert.ok(bodyLean(-4,0,8).pitch>0.03)
  assert.ok(bodyLean(2,0,8).pitch<0)
  assert.equal(bodyLean(0,0,8).pitch,0)
  assert.ok(Math.abs(bodyLean(-20,0,8).pitch)<=.045)
  assert.ok(bodyLean(0,.5,10).roll<0)
  assert.ok(bodyLean(0,-.5,10).roll>0)
  assert.equal(bodyLean(0,.5,0).roll,0)
})

test('driver glance follows indicator and steer, bounded',()=>{
  assert.equal(driverGlance(null),0)
  assert.equal(driverGlance({}),0)
  assert.ok(driverGlance({indicator:1})>0)
  assert.ok(driverGlance({indicator:-1})<0)
  assert.ok(driverGlance({steer:.4})>driverGlance({steer:.1}))
  assert.ok(Math.abs(driverGlance({steer:2,indicator:1}))<=.55)
  assert.notEqual(driverGlance({hazards:true},1),0)
})

test('detachRoots removes roots for compile and restores scene order',()=>{
  const scene=new T.Scene(),batch=new T.Group()
  const a=new T.Group(),b=new T.Group(),c=new T.Group()
  const light=new T.PointLight();b.add(light)
  scene.add(a,b,c)
  batch.children.push(b)
  const restore=detachRoots(batch,[...batch.children])
  assert.equal(b.parent,batch,'detached into the batch')
  assert.deepEqual(batch.children,[b],'listed once, not twice')
  assert.deepEqual(scene.children,[a,c],'scene counts only outside lights')
  restore()
  assert.deepEqual(scene.children,[a,b,c],'order restored')
  assert.equal(batch.children.length,0)
  // A root warmed in place detaches from its parent and returns.
  const restoreRoot=detachRoots(null,[b])
  assert.equal(b.parent,null)
  restoreRoot()
  assert.deepEqual(scene.children,[a,b,c])
})

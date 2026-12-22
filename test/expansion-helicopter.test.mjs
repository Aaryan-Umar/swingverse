import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  createHelicopter, helicopterAt, helicopterLocal, rotorHit,
  mainRotorHit, tailRotorHit, bodyHit, helicopterImpact,
  HELI_BOXES, HELI_SCALE_XZ, HELI_SCALE_Y, ROTOR_RADIUS, ROTOR_Y,
  SKID_Y, ANCHOR_RANGE, MAST_Z_LOCAL, TAIL_ROTOR_LOCAL, cruiseAltitude,
} from '../src/expansion/helicopter.js'

const ctx = () => ({scene:{add(){}},summit:{position:[0,460,0]},
  u:{night:{value:0}}})
// World point at helicopter-local (lx,ly,lz) for a state.
function at(state,lx,ly,lz) {
  const c = Math.cos(state.yaw), s = Math.sin(state.yaw)
  const x = lx*HELI_SCALE_XZ, z = lz*HELI_SCALE_XZ
  return {x:state.position.x+x*c+z*s,
    y:state.position.y+ly*HELI_SCALE_Y,
    z:state.position.z-x*s+z*c}
}

test('flight path varies, banks into the turn, and leaves/returns', () => {
  const a = helicopterAt(0,[0,0],272), b = helicopterAt(5,[0,0],272)
  assert.equal(a.present,true)
  assert.ok(a.position.distanceTo(b.position) > 20)
  assert.equal(helicopterAt(60,[0,0],272).present,false)
  assert.ok(cruiseAltitude(460) > 260 && cruiseAltitude(200) >= 245)
  // Radius/altitude breathe: no two sampled passes share a radius.
  const radii = [0,13,27,41].map(t => {
    const p = helicopterAt(t,[0,0],272).position
    return Math.hypot(p.x,p.z)
  })
  assert.ok(new Set(radii.map(r => r.toFixed(0))).size > 2)
  // Bank opposes the yaw rate sign (into the turn) and stays sane;
  // pitch is nose-down in cruise.
  for (const t of [0,8,16,24,32]) {
    const s = helicopterAt(t,[0,0],272)
    assert.ok(Math.abs(s.bank) < .4 && Math.abs(s.pitch) < .2)
    if (Math.abs(s.yawRate) > .005)
      assert.equal(Math.sign(s.bank),-Math.sign(s.yawRate))
    assert.ok(s.speed > 8 && s.speed < 24,`speed ${s.speed}`)
  }
  // Entry leg: far and high at the start of an appearance, settled
  // by mid-appearance.
  const entry = helicopterAt(80,[0,0],272) // phase 0
  const settled = helicopterAt(0,[0,0],272) // phase 20
  assert.ok(entry.present && entry.entry < .05)
  assert.ok(Math.hypot(entry.position.x,entry.position.z) >
    Math.hypot(settled.position.x,settled.position.z)+80)
  assert.ok(entry.position.y > settled.position.y+25)
})

test('main rotor disc is exact about the mast', () => {
  const s = helicopterAt(0,[0,0],272)
  const planeY = s.position.y+ROTOR_Y
  // Just inside / outside the rim, at blade height, lateral of mast.
  const inside = at(s,(ROTOR_RADIUS-.05)/HELI_SCALE_XZ,0,MAST_Z_LOCAL)
  inside.y = planeY-.9
  assert.equal(mainRotorHit(inside,s),true)
  const outside = at(s,(ROTOR_RADIUS+.05)/HELI_SCALE_XZ,0,MAST_Z_LOCAL)
  outside.y = planeY-.9
  assert.equal(mainRotorHit(outside,s),false)
  // Below the disc (hanging under the belly) and above it: safe.
  const below = at(s,0,0,MAST_Z_LOCAL); below.y = planeY-4
  assert.equal(mainRotorHit(below,s),false)
  const above = at(s,0,0,MAST_Z_LOCAL); above.y = planeY+1
  assert.equal(mainRotorHit(above,s),false)
  // Absent helicopter never kills.
  assert.equal(rotorHit(inside,helicopterAt(60,[0,0],272)),false)
})

test('tail rotor disc is a lethal ellipse on the fin', () => {
  const s = helicopterAt(0,[0,0],272)
  const t = TAIL_ROTOR_LOCAL
  const centre = at(s,t.x,t.y-.74,t.z) // player centre on disc centre
  assert.equal(tailRotorHit(centre,s),true)
  assert.equal(rotorHit(centre,s),true)
  // Beside the disc slab (starboard of the fin): safe.
  const beside = at(s,-.6,t.y-.74,t.z)
  assert.equal(tailRotorHit(beside,s),false)
  // Beyond the ellipse vertically: safe.
  const beyond = at(s,t.x,t.y+t.ry+.3,t.z)
  assert.equal(tailRotorHit(beyond,s),false)
})

test('body impact is exact: fuselage/tail hit, riding and hanging safe', () => {
  const s = helicopterAt(0,[0,0],272)
  // Centre inside the fuselage.
  assert.ok(bodyHit(at(s,0,-1.1,0),s) > 0)
  // Lateral of the fuselage, clear of every box.
  assert.equal(bodyHit(at(s,3.4,-1.1,0),s),0)
  // Tail boom side impact.
  assert.ok(bodyHit(at(s,.4,-.7,-7.2),s) > 0)
  // Standing on the boom top (feet at local .51): centre above box.
  assert.equal(bodyHit(at(s,0,.51,-7.2),s),0)
  // Standing on the boarding step, outboard of the fuselage.
  assert.equal(bodyHit(at(s,1.98,-1.87,.55),s),0)
  // Hanging from the hook below the belly.
  assert.equal(bodyHit(at(s,0,-4.2,0),s),0)
  // Skid rails collide (shapes) but do not damage.
  assert.equal(bodyHit(at(s,1.6,-3.1,-.75),s),0)
})

test('colliders match the model boxes and carry velocity + omega', async () => {
  const heli = createHelicopter(ctx())
  const s = heli.update(0)
  const shapes = heli.shapes(0)
  assert.equal(shapes.length,HELI_BOXES.length)
  const byTag = tag => shapes.filter(sh => sh.tag === tag)
  const fuselage = shapes[0]
  assert.ok(Math.abs(fuselage.w-5.1) < .01)
  assert.ok(Math.abs(fuselage.d-13.05) < .01)
  assert.ok(Math.abs(fuselage.h-2.8*HELI_SCALE_Y) < .01)
  const skids = byTag('helicopter-skid')
  assert.ok(skids.length >= 4)
  const rail = skids[0]
  // Rail top is the landable surface, just above SKID_Y.
  assert.ok(Math.abs(rail.y+rail.h/2-(s.position.y+SKID_Y+.31)) < .05)
  assert.ok(rail.roof && rail.d > 9)
  for (const sh of shapes) {
    assert.equal(sh.yaw,s.yaw)
    assert.ok(Math.abs(sh.omega-s.yawRate) < 1e-9)
    assert.ok(Math.hypot(sh.vx-s.velocity.x,sh.vz-s.velocity.z) < 1.2)
    assert.equal(sh.grip,false)
  }
  // Absent: no colliders.
  assert.deepEqual(heli.shapes(60),[])
  // Anchor hangs below the skids and is catchable from a rooftop.
  assert.ok(Math.abs(heli.anchor.y-(s.position.y+SKID_Y-.1)) < .01)
  const up = new T.Vector3(0,1,0)
  const roof = new T.Vector3(heli.anchor.x,heli.anchor.y-180,heli.anchor.z)
  assert.ok(heli.swingAnchor(roof,up))
  const far = new T.Vector3(heli.anchor.x,
    heli.anchor.y-ANCHOR_RANGE-25,heli.anchor.z)
  assert.equal(heli.swingAnchor(far,up),null)
  await heli.ready
})

test('impact damage scales with relative speed; rotors kill', () => {
  const s = helicopterAt(0,[0,0],272)
  const side = at(s,1.5,-1.1,0)
  const slow = helicopterImpact(side,s,{x:s.velocity.x,y:0,z:s.velocity.z})
  const fast = helicopterImpact(side,s,
    {x:s.velocity.x+30,y:0,z:s.velocity.z})
  assert.ok(slow.damage >= 8 && fast.damage > slow.damage)
  assert.ok(fast.damage <= 60 && !fast.lethal)
  const disc = at(s,3,0,MAST_Z_LOCAL)
  disc.y = s.position.y+ROTOR_Y-.9
  assert.deepEqual(helicopterImpact(disc,s),
    {kind:'rotor',damage:100,lethal:true})
  assert.equal(helicopterImpact(at(s,9,-4,0),s),null)
})

test('sourced model loads and matches the local frame', async () => {
  const heli = createHelicopter(ctx())
  assert.equal(await heli.ready,true)
  assert.equal(heli.modelLoaded,true)
  const s = heli.update(0)
  heli.group.updateMatrixWorld(true)
  // Vertex-level world bounds, back into local metres.
  const min = {x:1e9,y:1e9,z:1e9}, max = {x:-1e9,y:-1e9,z:-1e9}
  const v = new T.Vector3()
  heli.group.traverse(o => {
    if (!o.isMesh || o.geometry.type !== 'BufferGeometry') return
    if (o.parent?.name !== 'utility-helicopter' &&
        o.parent?.name !== 'rotor-main') return
    const pos = o.geometry.getAttribute('position')
    for (let i=0;i<pos.count;i++) {
      v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld)
      const l = helicopterLocal(v,s)
      for (const k of ['x','y','z']) {
        min[k] = Math.min(min[k],l[k]); max[k] = Math.max(max[k],l[k])
      }
    }
  })
  // Airframe + rotors: nose ~4.4, tail ~-10.1, skids ~-2.35,
  // rotor radius 7.6 local about the mast.
  // Forward rotor tip: mast z + disc radius, plus pitch tilt.
  assert.ok(max.z > 6.1 && max.z < 6.9,`rotor tip z ${max.z}`)
  assert.ok(min.z < -9.7 && min.z > -10.6,`tail z ${min.z}`)
  assert.ok(min.y < -2.2 && min.y > -2.75,`skid y ${min.y}`)
  assert.ok(max.x > 7.2 && max.x < 7.95,`rotor x ${max.x}`)
  assert.ok(min.x < -7.2 && min.x > -7.95,`rotor -x ${min.x}`)
})

test('night searchlight and rotor wash state', () => {
  const nightCtx = ctx(); nightCtx.u.night.value = 1
  nightCtx.groundHeight = () => 0
  const heli = createHelicopter(nightCtx)
  const s = heli.update(9)
  assert.equal(s.searchlight.on,true)
  assert.equal(s.searchlight.target.y,0)
  // Wash is nil at cruise over the street, strong when low.
  assert.equal(s.wash.strength,0)
  nightCtx.groundHeight = () => s.position.y-45
  const low = heli.update(9)
  assert.ok(low.wash.strength > .3,`wash ${low.wash.strength}`)
  // Player hanging in the downwash also raises it.
  nightCtx.groundHeight = () => 0
  const hanging = heli.update(9,
    {x:s.position.x,y:s.position.y-18,z:s.position.z,
     distanceTo:() => 18})
  assert.ok(hanging.wash.strength > .4)
  // Daylight: searchlight off.
  const day = createHelicopter(ctx())
  assert.equal(day.update(9).searchlight.on,false)
})

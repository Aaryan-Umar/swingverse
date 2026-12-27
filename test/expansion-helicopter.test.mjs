import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import {
  createHelicopter, helicopterAt, helicopterLocal, rotorHit, rotorWashForce,
  mainRotorHit, tailRotorHit, bodyHit, helicopterImpact,
  helicopterAudioMix, soundSwitchOff, pickSwingAnchor,
  HELI_BOXES, HELI_FLEET, HELI_ANCHORS, HELI_PADS, HELI_ABSENT,
  HELI_SCALE_XZ, HELI_SCALE_Y, resolveHeliPads,
  HELI_PAD_RADIUS, HELI_PAD_CLEAR_RADIUS,
  prepareBuildingAvoidance,
  ROTOR_RADIUS, ROTOR_Y, ROTOR_LOCAL_RADIUS, ROTOR_Y_LOCAL, SKID_Y, ANCHOR_RANGE, MAST_Z_LOCAL,
  TAIL_ROTOR_LOCAL, cruiseAltitude, helicopterWorld, rotorSweepHit,
} from '../src/expansion/helicopter.js'

const ctx = () => ({scene:{add(){}},summit:{position:[0,460,0]},
  u:{night:{value:0}}})
// World point at helicopter-local (lx,ly,lz) for a state.
function at(state,lx,ly,lz) {
  const v = helicopterWorld(lx,ly,lz,state,new T.Vector3())
  return {x:v.x,y:v.y,z:v.z}
}

test('flight path varies, banks into the turn, and leaves/returns', () => {
  const a = helicopterAt(0,[0,0],272), b = helicopterAt(5,[0,0],272)
  assert.equal(a.present,true)
  assert.ok(a.position.distanceTo(b.position) > 20)
  assert.equal(helicopterAt(280,[0,0],272).present,false)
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
    assert.ok(s.speed > 8 && s.speed < 26,`speed ${s.speed}`)
  }
  // No sky pop: an appearance begins landed on the pad with the
  // rotor stopped, spools up, and lifts vertically before transit.
  const spawn = helicopterAt(350,[0,0],272) // phase 0
  assert.ok(spawn.present && spawn.landed && spawn.rotorFactor === 0)
  assert.equal(spawn.segment,'spool-up')
  const spooling = helicopterAt(356,[0,0],272)
  assert.ok(spooling.rotorFactor > .3 && spooling.landed)
  const lifting = helicopterAt(367,[0,0],272) // mid vertical takeoff
  assert.equal(lifting.segment,'takeoff')
  assert.ok(Math.hypot(lifting.position.x-spawn.position.x,
    lifting.position.z-spawn.position.z) < .01)
  assert.ok(lifting.position.y > spawn.position.y+10)
  // And it ends the same way: touchdown, spool down to a stop on
  // the same pad, then absent.
  const touchdown = helicopterAt(634,[0,0],272)
  assert.ok(touchdown.landed && touchdown.rotorFactor > .9)
  assert.ok(touchdown.position.distanceTo(spawn.position) < .01)
  const stopped = helicopterAt(647,[0,0],272)
  assert.ok(stopped.present && stopped.landed &&
    stopped.rotorFactor === 0)
  const gone = helicopterAt(651,[0,0],272)
  assert.ok(!gone.present &&
    gone.position.distanceTo(spawn.position) < .01)
})

test('main rotor disc is exact about the mast', () => {
  const s = helicopterAt(0,[0,0],272)
  const planeY = s.position.y+ROTOR_Y
  // Just inside / outside the rim, at blade height, lateral of mast.
  const inside = at(s,(ROTOR_RADIUS-.05)/HELI_SCALE_XZ,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)
  assert.equal(mainRotorHit(inside,s),true)
  const outside = at(s,(ROTOR_RADIUS+.05)/HELI_SCALE_XZ,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)
  assert.equal(mainRotorHit(outside,s),false)
  // Below the disc (hanging under the belly) and above it: safe.
  const below = at(s,0,0,MAST_Z_LOCAL); below.y = planeY-4
  assert.equal(mainRotorHit(below,s),false)
  const above = at(s,0,0,MAST_Z_LOCAL); above.y = planeY+1
  assert.equal(mainRotorHit(above,s),false)
  // Absent helicopter never kills.
  assert.equal(rotorHit(inside,helicopterAt(280,[0,0],272)),false)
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
  const heli = await createHelicopter(ctx())
  const s = heli.update(0)
  const shapes = heli.shapes(0)
  // Fleet: every present ship contributes its exact box set.
  const present = heli.state.fleet.filter(s => s.present).length
  // Ship boxes for present ships, plus one deck collider per pad.
  assert.equal(shapes.length,HELI_BOXES.length*present+4)
  assert.equal(shapes.filter(sh => sh.tag === 'helipad').length,4)
  assert.equal(new Set(shapes.map(sh => sh.id)).size,shapes.length)
  const byTag = tag => shapes.filter(sh => sh.tag === tag)
  const fuselage = shapes.find(sh => sh.heliId === 'news')
  assert.ok(Math.abs(fuselage.w-5.1) < .01)
  assert.ok(Math.abs(fuselage.d-13.05) < .01)
  assert.ok(Math.abs(fuselage.h-2.8*HELI_SCALE_Y) < .01)
  const skids = byTag('helicopter-skid')
  assert.ok(skids.length >= 4)
  const rail = skids[0]
  // Rail centre is the pitched/banked model point, not yaw-only.
  const railCentre = helicopterWorld(1.6,-2.22,-.75,s,new T.Vector3())
  assert.ok(Math.abs(rail.y-railCentre.y) < .05 &&
    Math.hypot(rail.x-railCentre.x,rail.z-railCentre.z) < .05)
  assert.ok(rail.roof && rail.d > 9)
  for (const sh of shapes.filter(sh => sh.heliId === 'news' &&
      sh.tag !== 'helipad')) {
    assert.equal(sh.yaw,s.yaw)
    assert.ok(Math.abs(sh.omega-s.yawRate) < 1e-9)
    assert.ok(Math.hypot(sh.vx-s.velocity.x,sh.vz-s.velocity.z) < 1.2)
    assert.equal(sh.grip,false)
  }
  // News ship absent at t=280: its ship colliders go (its pad
  // deck stays), the fleet's remain.
  assert.ok(heli.shapes(280).every(sh => sh.heliId !== 'news' ||
    sh.tag === 'helipad'))
  assert.ok(heli.shapes(280).length > 0)
  // Anchor hangs below the skids and is catchable from a rooftop.
  assert.ok(heli.anchor.distanceTo(helicopterWorld(0,-2.43,0,s,new T.Vector3())) < .01)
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
  const disc = at(s,3,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)
  // source: the ship's position, for the directional damage arc.
  assert.deepEqual(helicopterImpact(disc,s),
    {kind:'rotor',damage:100,lethal:true,heliId:'news',
     source:{x:s.position.x,z:s.position.z}})
  assert.deepEqual(slow.source,{x:s.position.x,z:s.position.z},
    'body impacts carry the source too')
  assert.equal(helicopterImpact(at(s,9,-4,0),s),null)
})

test('sourced model loads and matches the local frame', async () => {
  const heli = await createHelicopter(ctx())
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

test('night searchlight and rotor wash state', async () => {
  const nightCtx = ctx(); nightCtx.u.night.value = 1
  nightCtx.groundHeight = () => 0
  const heli = await createHelicopter(nightCtx)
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
  const day = await createHelicopter(ctx())
  assert.equal(day.update(9).searchlight.on,false)
})

test('fleet: three liveries, distinct paths, capped presence', () => {
  assert.equal(HELI_FLEET.length,3)
  assert.deepEqual(HELI_FLEET.map(d => d.role),
    ['orbit','hover-search','transit-landing'])
  assert.equal(new Set(HELI_FLEET.map(d => d.body)).size,3)
  assert.equal(new Set(HELI_FLEET.map(d => d.scale)).size,3)
  // Presence is staggered: never more than three, usually 1-3.
  let maxSeen = 0, twoOrMore = 0
  for (let t=0;t<1200;t+=3) {
    const n = HELI_FLEET.filter(d =>
      helicopterAt(t,[0,0],272,d).present).length
    maxSeen = Math.max(maxSeen,n)
    if (n >= 2) twoOrMore++
  }
  assert.equal(maxSeen,3)
  assert.ok(twoOrMore > 200,`twoOrMore ${twoOrMore}`)
  // Speeds stay helicopter-plausible on every path, entry legs too.
  for (const d of HELI_FLEET)
    for (let t=0;t<600;t+=.5) {
      const s = helicopterAt(t,[0,0],272,d)
      if (s.present) assert.ok(s.speed < 46,`${d.id} t=${t} ${s.speed}`)
    }
  // Police: genuine hover stations and reposition legs.
  const policeModes = new Set()
  for (let t=0;t<300;t+=2) {
    const s = helicopterAt(t,[0,0],272,'police')
    if (s.present) policeModes.add(s.mode)
  }
  assert.ok(policeModes.has('hover-search'))
  assert.ok(policeModes.has('reposition'))
  // EMS: transits, approaches and landed pad dwells at pad height,
  // rotor spooled down, near-zero speed while landed.
  const emsModes = new Set()
  let landed = null
  for (let t=0;t<400;t+=1) {
    const s = helicopterAt(t,[0,0],272,'ems')
    if (!s.present) continue
    emsModes.add(s.mode)
    if (s.landed) landed = s
  }
  assert.ok(emsModes.has('transit') && emsModes.has('landed'))
  assert.ok(emsModes.has('landing-approach'))
  // Landed means skids on the pad deck (default deck altitude-92).
  assert.ok(landed &&
    Math.abs(landed.position.y+SKID_Y*landed.scale-(272-92)) < 1)
  const dwell = helicopterAt(50,[0,0],272,'ems') // mid pad dwell
  assert.equal(dwell.mode,'landed')
  assert.ok(dwell.speed < .5 && dwell.rotorFactor < .7)
  assert.equal(landed.bank,0)
})

test('designated anchors: belly, skids, tail boom, with markers', async () => {
  assert.deepEqual(HELI_ANCHORS.map(a => a.kind),
    ['belly','skid-left','skid-right','tail-boom'])
  const heli = await createHelicopter(ctx())
  await heli.ready
  const s = heli.update(0)
  assert.equal(heli.fleet.length,3)
  for (const unit of heli.fleet) {
    assert.equal(unit.anchors.length,4)
    assert.equal(unit.anchorMarkers.length,4)
    assert.ok(unit.anchorMarkers.every(r => r.name.startsWith('anchor-')))
  }
  // Primary belly anchor still hangs below the skids.
  assert.ok(heli.anchor.distanceTo(helicopterWorld(0,-2.43,0,s,new T.Vector3())) < .05)
  // A throw aimed at a skid ring or the boom ring catches that ring.
  const unit = heli.fleet[0]
  for (const kind of ['skid-left','tail-boom']) {
    const target = unit.anchors.find(a => a.kind === kind).point
    const origin = target.clone(); origin.y -= 28
    const aim = target.clone().sub(origin).normalize()
    const hit = heli.swingAnchor(origin,aim)
    assert.equal(hit.kind,kind)
    assert.equal(hit.heliId,'news')
  }
  // Picker rules: out of range / below / badly aimed are refused.
  const origin = new T.Vector3(0,0,0), up = new T.Vector3(0,1,0)
  const cand = (x,y,z,kind='belly') =>
    ({point:new T.Vector3(x,y,z),kind,heliId:'news'})
  assert.equal(pickSwingAnchor([cand(0,ANCHOR_RANGE+5,0)],origin,up),null)
  assert.equal(pickSwingAnchor([cand(0,-40,0)],origin,up),null)
  assert.equal(pickSwingAnchor([cand(90,20,0)],origin,up),null)
  assert.equal(pickSwingAnchor(
    [cand(3,100,0,'skid-left'),cand(0,100,0)],origin,up).kind,'belly')
})

test('fleet collision: scaled discs, per-ship shapes, fleet impact', async () => {
  const heli = await createHelicopter(ctx())
  await heli.ready
  // Police ship is 7% larger: its rotor disc and boxes scale too.
  const police = helicopterAt(60,[0,0],272,'police')
  assert.equal(police.present,true)
  const rim = at(police,(ROTOR_RADIUS*police.scale-1)/HELI_SCALE_XZ/
    police.scale,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)

  assert.equal(mainRotorHit(rim,police),true)
  const beyond = at(police,(ROTOR_RADIUS*police.scale+1)/HELI_SCALE_XZ/
    police.scale,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)

  assert.equal(mainRotorHit(beyond,police),false)
  const shapes = heli.shapes(60).filter(sh => sh.heliId === 'police' &&
    sh.tag !== 'helipad')
  assert.equal(shapes.length,HELI_BOXES.length)
  assert.ok(Math.abs(shapes[0].w-5.1*police.scale) < .01)
  assert.ok(shapes.some(sh => sh.tag === 'helicopter-skid' && sh.roof))
  // Impact through the fleet state finds the police rotor even
  // though the primary (news) state is the one handed over.
  heli.update(60)
  const fleetPolice = heli.state.fleet.find(x => x.id === 'police')
  const fleetRim = at(fleetPolice,
    (ROTOR_RADIUS*fleetPolice.scale-1)/HELI_SCALE_XZ/fleetPolice.scale,
    ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)
  const hit = helicopterImpact(fleetRim,heli.state)
  assert.equal(hit.lethal,true)
  assert.equal(hit.heliId,'police')
})

test('one shared spotlight, landing lights, shadow, LOD cull', async () => {
  const added = []
  const nightCtx = {scene:{add:o => added.push(o)},
    summit:{position:[0,460,0]},u:{night:{value:1}},
    groundHeight:() => 0}
  const heli = await createHelicopter(nightCtx)
  await heli.ready
  let spots = 0
  for (const root of added) root.traverse?.(o => {
    if (o.isSpotLight) spots++
  })
  assert.equal(spots,1,'fleet must share a single spotlight')
  const s = heli.update(50) // EMS landed on pad B, night
  const ems = s.fleet.find(x => x.id === 'ems')
  assert.equal(ems.mode,'landed')
  assert.ok(ems.landingLights > .9)
  assert.ok(heli.spot.visible)
  assert.ok(['news','police','ems'].includes(s.lampOwner))
  // Airframe casts (ready for a shadow camera) and the blob grounds it.
  let casters = 0
  heli.group.traverse(o => { if (o.isMesh && o.castShadow) casters++ })
  assert.ok(casters > 5)
  const dayCtx = ctx(); dayCtx.groundHeight = () => 240
  const day = await createHelicopter(dayCtx)
  const ds = day.update(0)
  assert.ok(ds.shadow.opacity > .05,`shadow ${ds.shadow.opacity}`)
  assert.ok(day.fleet[0].blob.visible)
  // Far player: detail kit culled, ship culled beyond 1.8 km.
  const far = new T.Vector3(s.position.x+3000,s.position.y,s.position.z)
  heli.update(50,far)
  assert.equal(heli.fleet[0].group.visible,false)
  const mid = new T.Vector3(s.position.x+900,s.position.y,s.position.z)
  heli.update(50,mid)
  assert.equal(heli.fleet[0].details.visible,false)
})

test('spatial audio mix: distance, absorption, doppler, wash', () => {
  const near = helicopterAudioMix({distance:50})
  const far = helicopterAudioMix({distance:400})
  assert.ok(near.gain > far.gain*3)
  assert.ok(near.filterHz > far.filterHz)
  const approaching = helicopterAudioMix(
    {distance:150,radialVelocity:-40})
  const receding = helicopterAudioMix({distance:150,radialVelocity:40})
  assert.ok(approaching.bladeRate > receding.bladeRate)
  assert.ok(approaching.toneHz > receding.toneHz)
  const washed = helicopterAudioMix({distance:120,wash:1})
  assert.ok(washed.gain > helicopterAudioMix({distance:120}).gain)
  assert.equal(helicopterAudioMix({distance:50,present:false}).gain,0)
  assert.equal(helicopterAudioMix({distance:900}).gain,0)
  // Sound off silences the rotor however near, washed or fast: the
  // rigs used to check the switch only when created, so turning
  // Sound off mid-game left a created rig sounding.
  assert.equal(helicopterAudioMix({distance:20,wash:1,muted:true}).gain,0)
  assert.ok(helicopterAudioMix({distance:20,wash:1}).gain>0)
  // The switch as sound.js keeps it: either key off is off, any
  // other value (or unreadable storage, where sound.js defaults
  // on) is on.
  const read = entries => key => entries[key] ?? null
  assert.equal(soundSwitchOff(read({})),false)
  assert.equal(soundSwitchOff(read({'swing-sound':'off'})),true)
  assert.equal(soundSwitchOff(read({'swing-music':'off'})),true)
  assert.equal(soundSwitchOff(read({'swing-sound':'on'})),false)
  assert.equal(soundSwitchOff(()=>{throw new Error('blocked')}),false)
  // Both rigs re-read it on every update (and before creating a
  // context), and the single rig's blade chop falls with its gain
  // instead of swinging the gain param ±.012 at gain 0.
  const src = readFileSync(new URL('../src/expansion/helicopter.js',import.meta.url),'utf8')
  assert.equal(src.match(/muted:soundSwitchOff\(\)/g)?.length,1)
  assert.equal(src.match(/const muted = soundSwitchOff\(\)/g)?.length,1)
  assert.equal(src.match(/if \(soundSwitchOff\(\)\) return/g)?.length,2)
  assert.match(src,/lfoGain\.gain\.setTargetAtTime\(Math\.min\(\.012,mix\.gain\)/)
  assert.doesNotMatch(src,/getItem\('swing-sound'\)/)
  const idle = helicopterAudioMix({distance:80,rotorFactor:.6})
  assert.ok(idle.bladeRate < near.bladeRate)
})

test('ships never meet: altitude bands keep the fleet separated', () => {
  let min = Infinity
  for (let t=0;t<3000;t+=2) {
    const states = HELI_FLEET.map(d => helicopterAt(t,[0,0],272,d))
    for (let i=0;i<3;i++) for (let j=i+1;j<3;j++) {
      if (!states[i].present || !states[j].present) continue
      min = Math.min(min,states[i].position.distanceTo(states[j].position))
    }
  }
  assert.ok(min > 26,`min separation ${min}`)
})

test('liveries regrade the sourced model; rotors animate', async () => {
  const heli = await createHelicopter(ctx())
  await heli.ready
  const fractions = unit => {
    let n=0,bright=0,orange=0,navy=0
    unit.group.traverse(o => {
      if (!o.isMesh || o.parent?.name !== 'utility-helicopter') return
      const color = o.geometry.getAttribute('color')
      if (!color) return
      for (let i=0;i<color.count;i++) {
        const r=color.getX(i),g=color.getY(i),b=color.getZ(i); n++
        if (r > .8 && g > .8) bright++
        if (r > .7 && g > .25 && g < .55 && b < .2) orange++
        if (b > .15 && b > r*2) navy++
      }
    })
    return {bright:bright/n,orange:orange/n,navy:navy/n}
  }
  const [news,police,ems] = heli.fleet.map(fractions)
  assert.ok(news.bright > .05 && news.orange === 0,`news ${JSON.stringify(news)}`)
  assert.ok(police.navy > .3 && police.bright < .02,`police ${JSON.stringify(police)}`)
  assert.ok(ems.orange > .15 && ems.navy === 0,`ems ${JSON.stringify(ems)}`)
  // Rotor angles integrate (spool-aware), blur disc present.
  const unit = heli.fleet[0]
  const main = unit.group.getObjectByName('main-rotor')
  const tail = unit.group.getObjectByName('tail-rotor')
  assert.ok(unit.group.getObjectByName('rotor-blur'))
  heli.update(10)
  const a0 = main.rotation.y, t0 = tail.rotation.x
  heli.update(10.05)
  assert.ok(main.rotation.y > a0 && tail.rotation.x > t0)
  const cruiseRate = (main.rotation.y-a0)/.05
  assert.ok(cruiseRate > 18 && cruiseRate < 28,`rate ${cruiseRate}`)
})

test('pooled spatial audio: nearest two voices, panned, doppler', async () => {
  const param = value => ({value,
    setTargetAtTime(v) { this.value = v }})
  const node = extra => ({connect:dest => dest,...extra})
  class FakeAudioContext {
    constructor() {
      this.sampleRate = 8000; this.currentTime = 0
      this.destination = node({})
      FakeAudioContext.instance = this
    }
    createBuffer(ch,len) {
      return {getChannelData:() => new Float32Array(len)}
    }
    createBufferSource() { return node({start() {}}) }
    createBiquadFilter() { return node({frequency:param(420)}) }
    createGain() { return node({gain:param(0)}) }
    createStereoPanner() { return node({pan:param(0)}) }
    createOscillator() {
      return node({frequency:param(440),start() {}})
    }
    resume() {}
  }
  globalThis.AudioContext = FakeAudioContext
  const handlers = {}
  globalThis.addEventListener = (name,fn) => { handlers[name] = fn }
  try {
    const heli = await createHelicopter(ctx())
    await heli.ready
    handlers.pointerdown()
    assert.ok(FakeAudioContext.instance,'audio rig created on gesture')
    const s = heli.update(0)
    const player = s.position.clone(); player.x += 60
    heli.update(0.05,player)
    const gains = heli.state.fleet.map(x => x.audio?.gain ?? -1)
    assert.ok(gains[0] > 0,`news gain ${gains}`)
    assert.equal(gains.filter(g => g > 0).length <= 2,true)
    assert.ok(heli.state.fleet[0].audio.bladeRate > 9)
    assert.ok(Math.abs(heli.state.fleet[0].audio.pan) <= .75)
  } finally {
    delete globalThis.AudioContext
    delete globalThis.addEventListener
  }
})

test('anchors match markers and rotors kill banked/pitched, swept', async () => {
  const heli = await createHelicopter(ctx())
  await heli.ready
  for (const t of [0,7,23,41]) {
    const s = heli.update(t)
    heli.fleet[0].group.updateMatrixWorld(true)
    for (const [i,a] of heli.fleet[0].anchors.entries()) {
      const marker = new T.Vector3()
      heli.fleet[0].anchorMarkers[i].getWorldPosition(marker)
      assert.ok(marker.distanceTo(a.point) < .02,
        `${a.kind} t=${t} off by ${marker.distanceTo(a.point)}`)
      assert.ok(a.point.velocity.length() > 1,'anchor carries velocity')
    }
    // Rim point on the visible tilted disc kills.
    const rim = helicopterWorld(ROTOR_LOCAL_RADIUS-.3,ROTOR_Y_LOCAL-.75,
      MAST_Z_LOCAL,s,new T.Vector3())
    assert.equal(mainRotorHit(rim,s),true,`rim t=${t}`)
  }
  // Swept: both frame endpoints outside the band, crossing kills.
  const s = heli.update(3)
  const above = helicopterWorld(4,ROTOR_Y_LOCAL+1.2,MAST_Z_LOCAL,s,new T.Vector3())
  const below = helicopterWorld(4,ROTOR_Y_LOCAL-2.2,MAST_Z_LOCAL,s,new T.Vector3())
  assert.equal(mainRotorHit(above,s),false)
  assert.equal(mainRotorHit(below,s),false)
  assert.equal(rotorSweepHit(above,below,s),true)
  assert.equal(helicopterImpact(below,s,null,above).lethal,true)
})

test('lifecycle: pad spawn/despawn, spool, absent a couple of minutes', () => {
  assert.equal(HELI_ABSENT,120)
  for (const def of HELI_FLEET) {
    assert.equal(def.cycle-def.present,HELI_ABSENT,def.id)
    const spawnT = (def.cycle-def.offset)%def.cycle
    const at = dt => helicopterAt(spawnT+dt,[0,0],272,def)
    const spawn = at(0)
    assert.ok(spawn.present && spawn.landed && spawn.rotorFactor === 0,
      `${def.id} spawns landed, rotor stopped`)
    // Spool-up is monotonic and the ship stays on the pad.
    let last = -1
    for (let dt = 0;dt < 13;dt += 1) {
      const s = at(dt)
      assert.ok(s.landed && s.rotorFactor >= last)
      assert.ok(s.position.distanceTo(spawn.position) < .01)
      last = s.rotorFactor
    }
    assert.equal(at(13).rotorFactor,1)
    // Vertical takeoff, then airborne mission/transit.
    const lift = at(17)
    assert.equal(lift.segment,'takeoff')
    assert.ok(Math.hypot(lift.position.x-spawn.position.x,
      lift.position.z-spawn.position.z) < .01)
    assert.ok(lift.position.y > spawn.position.y+15)
    // End of window: landed on the same pad, spooling down to a
    // stop before despawn; absent position is the pad, so the
    // next spawn is the same spot with no sky pop either way.
    const end = at(def.present-3)
    assert.ok(end.present && end.landed && end.rotorFactor === 0)
    assert.ok(end.position.distanceTo(spawn.position) < .01)
    const absent = at(def.present+60)
    assert.ok(!absent.present && absent.absentFor === 60)
    assert.ok(absent.position.distanceTo(spawn.position) < .01)
    assert.ok(at(def.cycle).present && at(def.cycle).landed)
    // Position is continuous across the whole cycle (no pops):
    // at 20 Hz sampling the ship never steps further than its
    // top speed allows.
    let prev = at(0).position, maxStep = 0
    for (let dt = .05;dt < def.cycle;dt += .05) {
      const pos = at(dt).position
      maxStep = Math.max(maxStep,pos.distanceTo(prev))
      prev = pos
    }
    assert.ok(maxStep < 3.2,`${def.id} max step ${maxStep}`)
  }
  // Initial state on load is plausible: news on orbit, police
  // spooling up on its pad, EMS in transit. Nothing mid-spawn.
  const initial = HELI_FLEET.map(d => helicopterAt(0,[0,0],272,d))
  assert.deepEqual(initial.map(s => s.segment),
    ['mission','spool-up','transit-out'])
  assert.ok(initial.every(s => s.present))
})

test('faster cruise, reposition and transit, still smooth', () => {
  const speeds = (id,segment) => {
    const out = []
    for (let t = 0;t < 3000;t += .5) {
      const s = helicopterAt(t,[0,0],272,id)
      if (s.present && segment(s)) out.push(s.speed)
    }
    return out.sort((a,b) => a-b)
  }
  const news = speeds('news',s => s.segment === 'mission')
  assert.ok(news[news.length>>1] > 14,
    `news cruise median ${news[news.length>>1]}`) // was ~11.9
  const police = speeds('police',s => s.mode === 'reposition')
  assert.ok(police[police.length-1] > 24,
    `police reposition peak ${police[police.length-1]}`) // was ~19
  const ems = speeds('ems',s => s.segment.startsWith('transit'))
  assert.ok(ems[ems.length>>1] > 26 && ems[ems.length-1] > 36,
    `ems transit median ${ems[ems.length>>1]}`) // was ~20 avg
  for (const def of HELI_FLEET)
    for (let t = 0;t < 3000;t += .5) {
      const s = helicopterAt(t,[0,0],272,def)
      if (s.present) assert.ok(s.speed < 52 && Math.abs(s.velocity.y) < 14,
        `${def.id} t=${t} speed ${s.speed} vy ${s.velocity.y}`)
    }
})

test('pads resolve onto clear rooftops; pad decks are visible', async () => {
  const buildings = []
  let seed = 7
  const rnd = () => { seed = (seed*1664525+1013904223)>>>0
    return seed/4294967296 }
  for (let x = -700;x <= 700;x += 85)
    for (let z = -700;z <= 700;z += 85) {
      if (rnd() < .18) continue
      const h = 70+rnd()*rnd()*360
      buildings.push({x:x+(rnd()-.5)*24,z:z+(rnd()-.5)*24,y:h/2-19,h,
        w:42+rnd()*26,d:42+rnd()*26,yaw:rnd() < .25 ? rnd()*.8 : 0,
        tag:'building'})
    }
  const pads = resolveHeliPads([0,0],260,buildings)
  assert.deepEqual(Object.keys(pads).sort(),
    ['ems','ems-b','news','police'])
  for (const pad of Object.values(pads)) {
    assert.ok(pad.roof,`${pad.id} on a roof`)
    const roof = buildings.find(b => b.x === pad.x && b.z === pad.z)
    assert.ok(roof && Math.abs(pad.surfaceY-(roof.y+roof.h/2+1.1)) < .01)
  }
  const spots = Object.values(pads)
  for (let i = 0;i < spots.length;i++)
    for (let j = i+1;j < spots.length;j++)
      assert.ok(Math.hypot(spots[i].x-spots[j].x,
        spots[i].z-spots[j].z) >= 190,'pads are distinct')
  // Through createHelicopter with building data on ctx: pad meshes
  // in the scene, deck colliders in shapes(), ships land on decks.
  const added = []
  const heli = await createHelicopter({scene:{add:o => added.push(o)},
    summit:{position:[0,420,0]},u:{night:{value:0}},shapes:buildings})
  await heli.ready
  const padMeshes = added.filter(o => o.name?.startsWith('helipad-'))
  assert.equal(padMeshes.length,4)
  assert.ok(heli.shapes(0).some(sh => sh.tag === 'helipad'))
  for (const unit of heli.fleet) {
    const s = heli.state.fleet.find(x => x.id === unit.def.id)
    assert.ok(s.pad.surfaceY > 40)
  }
})

test('building avoidance: sampled flight never phases through', () => {
  const buildings = []
  let seed = 7
  const rnd = () => { seed = (seed*1664525+1013904223)>>>0
    return seed/4294967296 }
  for (let x = -700;x <= 700;x += 85)
    for (let z = -700;z <= 700;z += 85) {
      if (rnd() < .18) continue
      const h = 70+rnd()*rnd()*360
      buildings.push({x:x+(rnd()-.5)*24,z:z+(rnd()-.5)*24,y:h/2-19,h,
        w:42+rnd()*26,d:42+rnd()*26,yaw:rnd() < .25 ? rnd()*.8 : 0,
        tag:'building'})
    }
  assert.ok(Math.max(...buildings.map(b => b.y+b.h/2)) > 340,
    'synthetic city has towers above cruise')
  const pads = resolveHeliPads([0,0],260,buildings)
  const avoidance = prepareBuildingAvoidance(buildings,[0,0],260)
  const rectDist = (b,x,z) => {
    const c = Math.cos(b.yaw), q = Math.sin(b.yaw)
    const u = (x-b.x)*c-(z-b.z)*q, v = (x-b.x)*q+(z-b.z)*c
    return Math.hypot(Math.max(Math.abs(u)-b.w/2,0),
      Math.max(Math.abs(v)-b.d/2,0))
  }
  let samples = 0, violations = 0, worst = Infinity
  for (const def of HELI_FLEET)
    for (let t = 0;t < 2200;t += 1) {
      const s = helicopterAt(t,[0,0],260,def,{pads,avoidance})
      if (!s.present || s.landed) continue
      samples++
      const skidY = s.position.y+SKID_Y*s.scale
      for (const b of buildings) {
        const top = b.y+b.h/2
        if (top < skidY-2) continue
        if (rectDist(b,s.position.x,s.position.z) < 13) {
          worst = Math.min(worst,skidY-top)
          if (skidY < top) violations++
        }
      }
      assert.ok(Math.abs(s.velocity.y) < 42,
        `${def.id} climb rate ${s.velocity.y} at t=${t}`)
    }
  assert.ok(samples > 3000)
  assert.equal(violations,0,`worst skid clearance ${worst}`)
})

test('stopped rotor and parked ship are not lethal', () => {
  const def = HELI_FLEET[1] // police, spooling at t=0..3
  const parked = helicopterAt(370,[0,0],272,def) // phase 0
  assert.ok(parked.landed && parked.rotorFactor === 0)
  const disc = at(parked,3,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)
  assert.equal(rotorHit(disc,parked),false)
  assert.equal(helicopterImpact(disc,parked),null)
  assert.equal(helicopterImpact(at(parked,0,-1.1,0),parked),null)
  // Once spooled past flight idle on the pad, the disc is lethal.
  const spooled = helicopterAt(379,[0,0],272,def) // phase 9
  assert.ok(spooled.landed && spooled.rotorFactor > .38)
  const disc2 = at(spooled,3,ROTOR_Y_LOCAL-.75,MAST_Z_LOCAL)
  assert.equal(rotorHit(disc2,spooled),true)
})

test('pad placement rejects roofs with objects in the clear cylinder', async () => {
  // One clear roof at each pad's desired offset, except news: its
  // best roof carries rooftop plant inside the pad footprint (a
  // bulkhead 10 m off centre, only 5 m over the roof — under the
  // old approach-cone threshold, so it used to poke through the
  // deck and the landing ship). A clear roof sits 60 m east.
  const roof = (x,z) => ({x,z,y:65,h:170,w:50,d:50,yaw:0,tag:'building'})
  const buildings = [
    roof(-480,120), roof(-420,120), // news: obstructed, then clear
    roof(560,-140), roof(-365,-265), roof(385,305),
    {x:-470,z:120,y:152.5,h:5,w:6,d:6,yaw:0,tag:'prop'}, // top 155
  ]
  const pads = resolveHeliPads([0,0],272,buildings)
  assert.equal(pads.news.x,-420,'news pad moved to the clear roof')
  assert.ok(pads.news.roof)
  // No pad has anything above deck level inside its clear cylinder.
  for (const pad of Object.values(pads)) {
    for (const b of buildings) {
      const top = b.y+b.h/2
      if (top <= pad.surfaceY) continue
      const d = Math.hypot(Math.max(Math.abs(pad.x-b.x)-b.w/2,0),
        Math.max(Math.abs(pad.z-b.z)-b.d/2,0))
      assert.ok(d >= HELI_PAD_CLEAR_RADIUS,
        `${pad.id} clear of obstruction at ${d} m`)
    }
  }
  // Pylon fallback also clears beside-centre objects: with only an
  // obstructed tower at the news offset, the deck sits above it.
  const fallback = resolveHeliPads([0,0],272,[
    roof(-480,120),
    {x:-466,z:120,y:152.5,h:5,w:6,d:6,yaw:0,tag:'prop'},
  ])
  assert.ok(fallback.news.surfaceY >= 156.1,
    `fallback deck ${fallback.news.surfaceY} above the plant`)
})

test('landed pose: deck collider is the disc, hook/rings clear the deck', async () => {
  const heli = await createHelicopter(ctx())
  await heli.ready
  // Police ship is spooling up landed on its pad at t=0.
  heli.update(0)
  const police = heli.fleet[1]
  assert.ok(police.state.landed)
  // Skids rest exactly on the deck surface.
  assert.ok(Math.abs(police.state.position.y+
    SKID_Y*police.state.scale-police.state.pad.surfaceY) < .01)
  // Anchor rings are hidden and the belly hook retracted on the
  // pad, and a parked ship offers no swing anchor.
  assert.ok(police.anchorMarkers.every(r => !r.visible))
  assert.ok(police.bellyHook.position.y > .15,
    `hook retracted ${police.bellyHook.position.y}`)
  const below = police.anchor.clone(); below.y -= 60
  assert.equal(police.swingAnchor(below,new T.Vector3(0,1,0)),null)
  // Deck colliders match the visible disc, rim included.
  const decks = heli.shapes(0).filter(sh => sh.tag === 'helipad')
  assert.equal(decks.length,4)
  for (const deck of decks) {
    assert.equal(deck.r,HELI_PAD_RADIUS)
    assert.equal(deck.w,HELI_PAD_RADIUS*2)
    assert.ok(Math.abs(deck.y+deck.h/2-
      heli.pads[deck.heliId === 'ems' && deck.x === heli.pads['ems-b'].x
        ? 'ems-b' : deck.heliId].surfaceY) < .01)
  }
})

test('rotor wash pushes down in the core and out at the disc edge, capped', () => {
  const heli = {present:true,rotorFactor:1,scale:1,id:'news',
    position:new T.Vector3(0,100,0)}
  // Dead centre, 10 m below: strong downwash, no outward direction.
  const core = rotorWashForce({x:0,y:90,z:0},heli)
  assert.ok(core.y < -9 && core.y >= -13,`core down ${core.y}`)
  assert.equal(core.x,0); assert.equal(core.z,0)
  // At the disc edge the outwash ring peaks, pointing away.
  const edge = rotorWashForce({x:ROTOR_RADIUS,y:90,z:0},heli)
  assert.ok(edge.x > 5 && edge.x <= 9,`edge out ${edge.x}`)
  assert.ok(edge.y < 0 && edge.y > core.y)
  // Fades with depth and distance; gone at the bounds.
  const deep = rotorWashForce({x:0,y:55,z:0},heli)
  assert.ok(deep.y < 0 && deep.y > core.y)
  assert.equal(rotorWashForce({x:0,y:39,z:0},heli),null)
  assert.equal(rotorWashForce({x:ROTOR_RADIUS*2,y:90,z:0},heli),null)
  // Riding height (skids ~2.6 m below centre) and above: no push,
  // so a rider is never shoved off. Idling/absent ships: none.
  assert.equal(rotorWashForce({x:1.6,y:97.4,z:0},heli),null)
  assert.equal(rotorWashForce({x:0,y:104,z:0},heli),null)
  assert.equal(rotorWashForce({x:0,y:90,z:0},
    {...heli,rotorFactor:.3}),null)
  assert.equal(rotorWashForce({x:0,y:90,z:0},
    {...heli,present:false}),null)
  // Spooling up scales with rotorFactor^2; caps hold everywhere.
  const spool = rotorWashForce({x:0,y:90,z:0},{...heli,rotorFactor:.5})
  assert.ok(Math.abs(spool.y-core.y*.25) < .01)
  for (let x = -24;x <= 24;x += 3) for (let y = 45;y < 100;y += 5) {
    const f = rotorWashForce({x,y,z:x/2},heli)
    if (!f) continue
    assert.ok(f.y >= -13 && Math.hypot(f.x,f.z) <= 9,
      `cap at ${x},${y}: ${f.x},${f.y},${f.z}`)
  }
  // Fleet state: strongest ship wins, never a sum past the caps.
  const far = {...heli,id:'police',
    position:new T.Vector3(0,140,0)}
  const fleet = {...far,fleet:[far,heli]}
  const f = rotorWashForce({x:0,y:90,z:0},fleet)
  assert.equal(f.heliId,'news')
  assert.ok(f.y >= -13)
})

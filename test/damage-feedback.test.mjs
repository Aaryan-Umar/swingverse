import test from 'node:test'
import assert from 'node:assert/strict'
import {createDamageArcs, damageArcEnvelope, lowHealthLevel,
  lowHealthOpacity, screenBearing, sourceWorldAngle,
  DAMAGE_ARC_LIFE, LOW_HEALTH_FRACTION}
  from '../src/expansion/damage-feedback.js'
import {relativeBearing} from '../src/expansion/combat.js'

const near = (a,b,eps=1e-9) => Math.abs(a-b) < eps

test('arc bearing: ahead is top, right is clockwise, behind is bottom', () => {
  const player = {x:0,z:0}
  // Camera aim yaw 0 faces +z (body convention).
  assert.ok(near(screenBearing(0,sourceWorldAngle(player,{x:0,z:5})),0),
    'attacker ahead -> arc at top')
  assert.ok(screenBearing(0,sourceWorldAngle(player,{x:-5,z:0})) > 1.4,
    'attacker to the right -> positive (clockwise) bearing')
  assert.ok(screenBearing(0,sourceWorldAngle(player,{x:5,z:0})) < -1.4,
    'attacker to the left -> negative bearing')
  assert.ok(near(Math.abs(
    screenBearing(0,sourceWorldAngle(player,{x:0,z:-5}))),Math.PI),
    'attacker behind -> arc at bottom')
  // Same sign convention as the combat HUD arrow, for any yaw.
  for (const yaw of [0,.7,-2.1,3.0])
    for (const src of [{x:3,z:4},{x:-6,z:1},{x:2,z:-8}])
      assert.ok(near(
        screenBearing(yaw,sourceWorldAngle(player,src)),
        relativeBearing(yaw,player,src),1e-9),
        `bearing agrees with relativeBearing at yaw ${yaw}`)
})

test('arc stays glued to its source while the camera turns', () => {
  const arcs = createDamageArcs()
  const player = {x:10,z:10}
  arcs.hit({amount:12,
    worldAngle:sourceWorldAngle(player,{x:10,z:20})}) // due +z
  assert.ok(near(arcs.view(0)[0].angle,0),'ahead when facing it')
  // Turn the camera 90 degrees: the same attacker is now off to one
  // side, so the arc must move around the ring, not stay at top.
  const turned = arcs.view(Math.PI/2)[0].angle
  assert.ok(near(Math.abs(turned),Math.PI/2),'arc tracked the turn')
  assert.ok(near(arcs.view(Math.PI)[0].angle,Math.PI) ||
    near(arcs.view(Math.PI)[0].angle,-Math.PI),
    'facing away puts the arc at the bottom')
})

test('directionless hits pin to a screen angle; sourceless hits draw no arc', () => {
  const arcs = createDamageArcs()
  // A fall: below, whatever the camera does.
  assert.equal(arcs.hit({amount:20,screenAngle:Math.PI}),true)
  assert.ok(near(arcs.view(1.23)[0].angle,Math.PI))
  assert.ok(near(arcs.view(-2.5)[0].angle,Math.PI))
  // No source at all (legacy caller): flash only, no invented arc.
  assert.equal(arcs.hit({amount:20}),false)
  assert.equal(arcs.count,1)
  assert.equal(sourceWorldAngle({x:0,z:0},null),null)
  assert.equal(sourceWorldAngle({x:0,z:0},{x:0,z:0}),null,
    'source on top of the player has no direction')
  assert.equal(sourceWorldAngle({x:0,z:0},{worldAngle:1.1}),1.1)
})

test('arc strength scales with damage, holds, then fades out', () => {
  const arcs = createDamageArcs()
  arcs.hit({amount:6,worldAngle:0})
  const light = arcs.view(0)[0].opacity
  arcs.clear()
  arcs.hit({amount:40,worldAngle:0})
  const heavy = arcs.view(0)[0].opacity
  assert.ok(light > .3 && heavy > light && heavy <= 1)
  arcs.clear()
  arcs.hit({amount:1,worldAngle:0,lethal:true})
  assert.equal(arcs.view(0)[0].opacity,1,'lethal hit is full strength')
  // Envelope: full through the hold, gone by the life.
  assert.equal(damageArcEnvelope(0),1)
  assert.equal(damageArcEnvelope(.25),1)
  assert.ok(damageArcEnvelope(.7) > 0 && damageArcEnvelope(.7) < 1)
  assert.equal(damageArcEnvelope(DAMAGE_ARC_LIFE),0)
  arcs.step(DAMAGE_ARC_LIFE+.01)
  assert.equal(arcs.count,0,'expired arcs are dropped')
  assert.deepEqual(arcs.view(0),[])
})

test('simultaneous hits: same direction refreshes, cap drops the faintest', () => {
  const arcs = createDamageArcs({max:3})
  arcs.hit({amount:10,worldAngle:0})
  arcs.step(.8) // first arc well into its fade
  arcs.hit({amount:10,worldAngle:.2}) // same attacker, again
  assert.equal(arcs.count,1,'repeat hit refreshes instead of stacking')
  assert.ok(arcs.view(0)[0].opacity > .5,'refreshed arc is bright again')
  arcs.hit({amount:10,worldAngle:1.6})
  arcs.hit({amount:10,worldAngle:-1.6})
  assert.equal(arcs.count,3,'hits from three sides show three arcs')
  arcs.hit({amount:30,worldAngle:Math.PI})
  assert.equal(arcs.count,3,'cap holds')
  assert.ok(arcs.view(0).some(a => Math.abs(Math.abs(a.angle)-Math.PI) < .01),
    'the new heavy hit from behind is shown')
  arcs.clear()
  assert.equal(arcs.count,0)
})

test('low-health cue: off above threshold, persistent and stronger below', () => {
  assert.equal(lowHealthLevel(100),0)
  assert.equal(lowHealthLevel(LOW_HEALTH_FRACTION*100),0)
  assert.equal(lowHealthOpacity(60,3),0)
  assert.ok(lowHealthLevel(30) > 0,'readable already at 30 HP')
  assert.ok(lowHealthLevel(10) > lowHealthLevel(20))
  assert.ok(lowHealthLevel(20) > lowHealthLevel(30))
  // Persistent: at 20 HP the vignette never pulses away to nothing.
  let min = Infinity, max = 0
  for (let t = 0; t < 10; t += .01) {
    const o = lowHealthOpacity(20,t)
    min = Math.min(min,o); max = Math.max(max,o)
  }
  assert.ok(min > .2,`cue floor stays visible (min ${min.toFixed(3)})`)
  assert.ok(max > min,'heartbeat pulse rides on the floor')
  assert.ok(max <= .85,'pulse never whites out the screen edges')
  // Worse HP, stronger cue at every phase of the pulse.
  for (let t = 0; t < 4; t += .05)
    assert.ok(lowHealthOpacity(8,t) > lowHealthOpacity(28,t))
  // Reduced shake: same cue, steady -- no pulse, still persistent.
  const steady = lowHealthOpacity(15,0,{reduced:true})
  assert.ok(steady > .3)
  for (let t = 0; t < 4; t += .37)
    assert.equal(lowHealthOpacity(15,t,{reduced:true}),steady)
  // Healing back over the threshold clears it; regen is untouched.
  assert.equal(lowHealthOpacity(36,1),0)
})

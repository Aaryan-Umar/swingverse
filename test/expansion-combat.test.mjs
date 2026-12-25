import test from 'node:test'
import assert from 'node:assert/strict'
import {ATTACKS,COMBO,CORE_ATTACKS,stepProfile,poseEnvelope,attackPhase,pickTarget,inHitArc,enemyDamage,
  canChain,chooseAttack,crimeSpot,relativeBearing,createCombat,
  LEASH,clampToLeash,lensAimYaw,
  ENEMY_KINDS,ENEMY_ATTACKS,CRIMES,kindAttack,shieldBlocks,poiseDamage,
  assignSlots,SLOT_ANGLES,styleRank,stylePoints,dodgeGrade,throwableEnemy,
  GADGETS,tripTrigger,PROP_KINDS,MOVE_NAMES,
  TUTORIAL_STEPS,tutorialText,btnLabel}
  from '../src/expansion/combat.js'
import {mapPlaces} from '../src/map-places.js'
import * as T from 'three'
import {createExpansionSettings,ANIM_LABS} from '../src/expansion/settings.js'

test('combat attacks have anticipation, strike and recovery', () => {
  for (const [name,a] of Object.entries(ATTACKS)) {
    assert.ok(a.hit > .08 && a.hit < a.dur, name)
    assert.equal(attackPhase(name,0),'windup')
    assert.equal(attackPhase(name,a.hit+.01),'strike')
    assert.equal(attackPhase(name,a.dur+.01),'done')
    const mid = poseEnvelope(name,a.hit/a.dur)
    assert.ok(mid.strike > .95, name+' strike peak')
  }
  assert.deepEqual(COMBO,['jab','cross','hook'],'3-hit core combo')
  assert.equal(ATTACKS.jab.next,'cross')
  assert.equal(ATTACKS.hook.next,'jab')
  // Core set is small; every core move carries root motion or is a
  // travel/slam move, and pose twist coils then unwinds.
  assert.ok(CORE_ATTACKS.length<=11,CORE_ATTACKS.join(','))
  for (const name of CORE_ATTACKS) {
    const a=ATTACKS[name]
    assert.ok(a.step>0||name==='webStrike'||name==='groundPound',name+' step')
    assert.ok(poseEnvelope(name,.1).twist<0,name+' coils')
    assert.ok(poseEnvelope(name,a.hit/a.dur).twist>0,name+' unwinds')
  }
  assert.ok(stepProfile('jab',.05)<0,'step recoils first')
  assert.ok(stepProfile('jab',ATTACKS.jab.hit+.05)>.95,'step lands by contact')
})

test('soft lock-on prefers centred nearby enemies and skips downed', () => {
  const p={x:0,y:0,z:0}
  const ahead={x:0,y:0,z:8,hp:50,state:'chase'}
  const side={x:6,y:0,z:1,hp:50,state:'chase'}
  const down={x:0,y:0,z:2,hp:0,state:'down'}
  assert.equal(pickTarget([side,down,ahead],p,0),ahead)
  assert.equal(pickTarget([down],p,0),null)
})

test('hit arc respects range and facing', () => {
  const p={x:0,y:0,z:0}
  assert.ok(inHitArc('jab',p,0,{x:0,y:0,z:1.8}))
  assert.ok(!inHitArc('jab',p,0,{x:0,y:0,z:-1.8}))
  assert.ok(!inHitArc('jab',p,0,{x:0,y:0,z:4}))
  assert.ok(inHitArc('hook',p,0,{x:1.4,y:0,z:.8}))
})

test('brutes soak damage, batons hit harder', () => {
  assert.ok(enemyDamage('brute',20) < enemyDamage('brawler',20))
  assert.ok(enemyDamage('baton',20) > enemyDamage('brawler',20))
})

test('anim lab setting validates and cycles', () => {
  const store={v:null,getItem(){return this.v},setItem(k,v){this.v=v}}
  const s=createExpansionSettings(store)
  assert.equal(s.animLab,'mixamo')
  assert.equal(s.cycle('animLab'),'supavoxel')
  assert.equal(s.cycle('animLab'),'stride')
  assert.equal(s.cycle('animLab'),'mixamo')
  assert.deepEqual(ANIM_LABS,['mixamo','supavoxel','stride'])
  s.set('animLab','bogus'); assert.equal(s.animLab,'mixamo')
})


test('chain cancels recovery only after the strike and hit-stop', () => {
  assert.equal(canChain('jab',ATTACKS.jab.hit-.01),false)
  assert.equal(canChain('jab',ATTACKS.jab.hit+.03),false)
  assert.equal(canChain('jab',ATTACKS.jab.hit+.07),true)
  assert.equal(canChain('jab',ATTACKS.jab.hit+.07,.04),false)
  assert.equal(canChain('jab',ATTACKS.jab.dur+.01),false)
})

test('attack choice covers the variety by context', () => {
  const base={buffered:'attack',grounded:true,mode:'ground',speed:0,vy:0,
    dive:false,crouch:false,focus:0,height:0,counterWindow:false,
    targetDist:2,targetWebbed:false}
  assert.equal(chooseAttack(base),'jab')
  assert.equal(chooseAttack({...base,crouch:true}),'jab','no sweep in core set')
  assert.equal(chooseAttack({...base,speed:12}),'jab','no flying kick in core set')
  assert.equal(chooseAttack({...base,targetDist:9}),'webStrike')
  assert.equal(chooseAttack({...base,targetDist:9,targetWebbed:true}),'webStrike','no web-yank')
  assert.equal(chooseAttack({...base,counterWindow:true}),'counter')
  assert.equal(chooseAttack({...base,mode:'swing',grounded:false,targetDist:30}),null)
  assert.equal(chooseAttack({...base,buffered:'heavy'}),'launcher')
  assert.equal(chooseAttack({...base,buffered:'heavy',focus:100}),'finisher')
  assert.equal(chooseAttack({...base,buffered:'heavy',focus:100,targetDist:12}),'launcher')
  assert.equal(chooseAttack({...base,buffered:'heavy',grounded:false,mode:'air',vy:-9,height:14}),'groundPound')
  assert.equal(chooseAttack({...base,grounded:false,mode:'air',vy:-9,dive:true}),'groundPound')
  assert.equal(chooseAttack({...base,grounded:false,mode:'air',vy:2}),'airJab')
})

test('crime gathers ahead at street level, arrow bears right', () => {
  const p={x:100,y:40,z:-50}
  for (const roll of [0,.5,1]) {
    const spot=crimeSpot(p,0,roll)
    assert.ok(spot.dist>=30&&spot.dist<=46)
    assert.ok(spot.z>p.z+20,'ahead of the player')
    assert.ok(Math.abs(spot.y-(-19.05))<.01,'street level, not rooftop')
  }
  assert.ok(Math.abs(relativeBearing(0,{x:0,z:0},{x:0,z:10}))<.001)
  assert.ok(relativeBearing(0,{x:0,z:0},{x:-10,z:0})>1.4,'right is positive')
  assert.ok(relativeBearing(0,{x:0,z:0},{x:10,z:0})<-1.4)
  assert.ok(enemyDamage('brawler',20,true)>enemyDamage('brawler',20))
})

test('simulated fight: crime marker, combo, pound on landing', () => {
  const motor={position:new T.Vector3(0,-19.05,0),velocity:new T.Vector3(),
    yaw:0,action:{mode:'ground',wall:null}}
  const ctx={scene:new T.Scene(),camera:new T.PerspectiveCamera()}
  const c=createCombat(ctx,{motor,settings:{},hurt:()=>{}})
  const step=(input={},n=1)=>{for(let i=0;i<n;i++){
    c.before(1/60,input,true)
    motor.position.addScaledVector(motor.velocity,1/60)
    if(motor.action.mode!=='ground')motor.velocity.y-=22/60
    if(motor.position.y<=-19.05){motor.position.y=-19.05
      if(motor.velocity.y<0)motor.velocity.y=0
      if(motor.action.mode==='air')motor.action.mode='land'}
    c.step(1/60,motor.position,true)}}
  c.spawnNow({x:0,y:-19.05,z:38})
  assert.equal(c.encounter.aggro,false,'gang holds its corner')
  assert.ok(mapPlaces().some(p=>p.kind==='crime'),'crime on the maps')
  step({},180)
  assert.ok(c.enemies.every(e=>Math.hypot(e.x,e.z)>30),'no hunt across the city')
  c.clear()
  assert.ok(!mapPlaces().some(p=>p.kind==='crime'),'marker clears with the crime')
  // Combo chains in order against a target kept in front.
  c.spawnNow({x:0,y:-19.05,z:1.6})
  c.enemies.forEach((e,i)=>{if(i>0){e.x=40;e.z=40;e.homeX=40;e.homeZ=40}})
  c.enemies[0].x=motor.position.x; c.enemies[0].z=motor.position.z+1.6
  const seen=[]
  for(let i=0;i<150;i++){
    const press=i%16===0, before=c.attack?.name
    step({attackDown:press,attack:press})
    if(c.attack&&c.attack.name!==before)seen.push(c.attack.name)
    const t=c.enemies[0]
    if(t.hp>0&&t.state!=='launched'){t.x=motor.position.x;t.z=motor.position.z+1.6;t.y=motor.position.y}
  }
  assert.deepEqual(seen.slice(0,4),['jab','cross','hook','jab'])
  c.clear()
  // Ground pound damages on touchdown, not mid-fall.
  motor.position.set(0,-5.05,0); motor.velocity.set(0,-8,0); motor.action.mode='air'
  c.spawnNow({x:0,y:-19.05,z:2})
  step({heavyDown:true})
  assert.equal(c.attack.name,'groundPound')
  let damagedAt=null
  for(let i=0;i<120;i++){step({})
    if(damagedAt===null&&c.enemies.some(e=>e.hp<e.maxHp))damagedAt=motor.position.y}
  assert.ok(damagedAt!==null&&damagedAt<-18.5,'hit at street level: '+damagedAt)
  c.clear()
})

test('enemy kinds, tells and crime waves are distinct and readable', () => {
  assert.deepEqual(Object.keys(ENEMY_KINDS).sort(),
    ['bat','brawler','brute','gunner','shield'])
  assert.ok(ENEMY_KINDS.brute.hp > ENEMY_KINDS.shield.hp)
  assert.ok(ENEMY_KINDS.gunner.ring > 9,'gunner holds a band')
  assert.ok(ENEMY_KINDS.brute.mass < ENEMY_KINDS.brawler.mass)
  for (const [name,a] of Object.entries(ENEMY_ATTACKS)) {
    assert.ok(a.windup >= .45,name+' tell is readable')
    assert.ok(a.recover >= .5,name+' punish window')
    assert.ok(a.dmg > 0 && a.pose && a.pitch > 0,name)
  }
  assert.equal(kindAttack('bat'),'bat')
  assert.equal(kindAttack('shield'),'bash')
  assert.equal(kindAttack('brawler',0),'hook')
  assert.equal(kindAttack('brawler',.9),'jab')
  for (const [key,crime] of Object.entries(CRIMES)) {
    assert.ok(crime.waves.length >= 2,key+' has waves')
    assert.ok(crime.reward > 0,key+' pays focus')
    for (const wave of crime.waves)
      for (const kind of wave) assert.ok(ENEMY_KINDS[kind],key+' '+kind)
  }
  assert.ok(CRIMES.hideout.waves.length > CRIMES.mugging.waves.length)
})

test('shield blocks frontal light attacks only', () => {
  const p={x:0,y:0,z:0}
  const shield={kind:'shield',x:0,z:2,yaw:Math.PI,state:'chase',webbed:0}
  assert.ok(shieldBlocks(shield,p,'jab'),'frontal jab blocked')
  assert.ok(!shieldBlocks(shield,p,'hook'),'combo hook breaks guard')
  assert.ok(!shieldBlocks(shield,p,'launcher'))
  assert.ok(!shieldBlocks({...shield,yaw:0},p,'jab'),'behind gets through')
  assert.ok(!shieldBlocks({...shield,state:'stagger'},p,'jab'))
  assert.ok(!shieldBlocks({...shield,webbed:2},p,'jab'),'webbed drops guard')
  assert.ok(poiseDamage('launcher',10) > poiseDamage('jab',10))
})

test('ring slots spread the group around the player', () => {
  const p={x:0,y:0,z:0}
  const enemies=[0,1,2,3,4].map(i=>({kind:'brawler',hp:50,state:'chase',
    x:Math.sin(i*1.25)*4,z:Math.cos(i*1.25)*4}))
  enemies.push({kind:'gunner',hp:50,state:'chase',x:11,z:3})
  assignSlots(enemies,p,0)
  const slots=enemies.slice(0,5).map(e=>e.slotIndex)
  assert.equal(new Set(slots).size,5,'no two share a slot')
  assert.ok(enemies.slice(0,5).some(e=>Math.abs(e.slot)>1.2),'flankers exist')
  assert.ok(SLOT_ANGLES.length>=6)
})

function makeSim(heal=()=>0) {
  const motor={position:new T.Vector3(0,-19.05,0),velocity:new T.Vector3(),
    yaw:0,action:{mode:'ground'}}
  const ctx={scene:new T.Scene(),camera:new T.PerspectiveCamera()}
  let hurtTotal=0
  const c=createCombat(ctx,{motor,settings:{},
    hurt:a=>{hurtTotal+=a},heal})
  const step=(input={},n=1)=>{for(let i=0;i<n;i++){
    c.before(1/60,input,true)
    motor.position.addScaledVector(motor.velocity,1/60)
    if (motor.action.mode==='ground'||motor.action.mode==='land')
      motor.position.y=-19.05
    c.step(1/60,motor.position,true)}}
  return {motor,c,step,get hurtTotal(){return hurtTotal}}
}
const isolate=(c,kind)=>{ // keep one kind, park the rest far away
  let kept=null
  for (const e of c.enemies) {
    if (e.kind===kind&&!kept) kept=e
    else { e.x=e.homeX=60; e.z=e.homeZ=60; e.cooldown=99 }
  }
  return kept
}

test('sim: shield block, brute armour, poise break, knockdown get-up', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:1.7},'robbery')
  const shield=isolate(c,'shield')
  shield.x=0; shield.z=1.7; shield.yaw=Math.PI; shield.cooldown=99
  const hp0=shield.hp
  step({attackDown:true,attack:true}); step({},40)
  assert.ok(hp0-shield.hp<=2,'frontal jab mostly blocked: '+(hp0-shield.hp))
  assert.match(c.note,/SHIELD BLOCKS/)
  shield.state='chase'; shield.x=0; shield.z=1.7; shield.yaw=Math.PI
  motor.position.set(0,-19.05,0); motor.yaw=0
  const hp1=shield.hp
  step({heavyDown:true}); step({},40)
  assert.ok(hp1-shield.hp>=8,'launcher gets through: '+(hp1-shield.hp))
  c.clear()
  // Brute armours through a jab (flinch), launcher breaks poise open.
  c.spawnNow({x:0,y:-19.05,z:1.7},'armsDeal')
  const brute=isolate(c,'brute')
  brute.x=0; brute.z=1.7; brute.yaw=Math.PI; brute.cooldown=99
  step({attackDown:true,attack:true}); step({},12)
  assert.ok(['flinch','chase'].includes(brute.state),
    'jab only flinches brute: '+brute.state)
  brute.poise=5; brute.state='chase'; brute.x=0; brute.z=1.7
  motor.position.set(0,-19.05,0); motor.yaw=0
  step({heavyDown:true}); step({},30)
  assert.ok(['launched','knockdown','getup'].includes(brute.state),
    'poise break launches: '+brute.state)
  step({},240)
  assert.ok(['chase','windup','recover','enter'].includes(brute.state),
    'gets back up and rejoins: '+brute.state)
  c.clear()
})

test('sim: waves run in and stopping the crime pays focus', () => {
  const {c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:5},'mugging')
  assert.equal(c.encounter.wave,0)
  step({},30) // aggro (spawned close)
  for (const e of c.enemies) { e.hp=0; e.state='down' }
  const focus0=c.focus
  step({},150)
  assert.equal(c.encounter.wave,1,'second wave arrived')
  assert.ok(c.enemies.some(e=>e.hp>0),'reinforcements alive')
  assert.ok(c.focus>focus0,'wave paid focus')
  for (const e of c.enemies) { e.hp=0; e.state='down' }
  step({},30)
  assert.equal(c.encounter,null,'crime cleared')
  assert.equal(c.crimesStopped,1)
  assert.match(c.note,/MUGGING STOPPED/)
  assert.ok(c.focus>=CRIMES.mugging.reward,'reward paid: '+c.focus)
})

test('sim: tokens cap attackers, gunner holds band, brute charges', () => {
  const sim=makeSim(); const {c,step}=sim
  c.spawnNow({x:0,y:-19.05,z:6},'robbery')
  let maxMelee=0; const gunnerDists=[]
  for (let i=0;i<720;i++) {
    step({})
    maxMelee=Math.max(maxMelee,c.enemies.filter(e=>e.hp>0&&
      e.kind!=='gunner'&&e.state==='windup').length)
    const g=c.enemies.find(e=>e.kind==='gunner'&&e.hp>0)
    if (g&&i>300) gunnerDists.push(Math.hypot(g.x,g.z))
  }
  assert.ok(maxMelee<=2,'attack tokens hold: '+maxMelee)
  gunnerDists.sort((a,b)=>a-b)
  const median=gunnerDists[Math.floor(gunnerDists.length/2)]
  assert.ok(median>7&&median<18,'gunner band: '+median)
  assert.ok(sim.hurtTotal>0,'idle player gets hit')
  c.clear()
  c.spawnNow({x:0,y:-19.05,z:8},'armsDeal')
  const brute=isolate(c,'brute')
  brute.x=0; brute.z=8; brute.cooldown=-1
  let sawCharge=false
  for (let i=0;i<240&&!sawCharge;i++) {
    step({})
    sawCharge=brute.state==='charge'||brute.attackName==='charge'
  }
  assert.ok(sawCharge,'brute telegraphs a charge from range')
  c.clear()
})

test('sim: webbing builds on shield, focus heal spends 50', () => {
  let healed=0
  const {motor,c,step}=makeSim(amount=>{healed+=amount;return amount})
  c.spawnNow({x:0,y:-19.05,z:6},'robbery')
  const shield=isolate(c,'shield')
  shield.x=0; shield.z=6; shield.cooldown=99
  motor.yaw=0
  step({webDown:true}); step({},25)
  assert.notEqual(shield.state,'webbed','one shot only slows a shield')
  shield.x=0; shield.z=6
  step({webDown:true}); step({},10)
  assert.equal(shield.state,'webbed','second shot sticks')
  c.clear()
  // Earn focus on a kept-alive target, then heal with crouch+heavy.
  c.spawnNow({x:0,y:-19.05,z:1.7},'mugging')
  const target=c.enemies[0]
  for (const e of c.enemies.slice(1)) { e.x=e.homeX=60; e.z=e.homeZ=60 }
  for (let i=0;i<900&&c.focus<55;i++) {
    target.hp=target.maxHp; target.cooldown=99
    if (target.state!=='launched') {
      target.x=motor.position.x; target.z=motor.position.z+1.7
      target.y=motor.position.y
    }
    step({attackDown:i%22===0,attack:i%22===0})
  }
  assert.ok(c.focus>=50,'focus earned: '+c.focus)
  step({},45) // let the current attack finish
  const focus0=c.focus
  step({crouch:true,heavyDown:true}); step({},5)
  assert.equal(healed,40,'focus heal landed')
  assert.ok(c.focus<=focus0-50,'focus spent: '+focus0+' -> '+c.focus)
  c.clear()
})

test('style ranks reward variety over repetition', () => {
  assert.equal(styleRank(0),'D'); assert.equal(styleRank(300),'C')
  assert.equal(styleRank(1400),'A'); assert.equal(styleRank(3600),'SS')
  assert.equal(styleRank(5200),'SSS')
  const fresh=stylePoints('hook',{variety:4,repeat:0,combo:5})
  const stale=stylePoints('hook',{variety:1,repeat:3,combo:5})
  assert.ok(fresh>stale*2,'variety beats spam: '+fresh+' vs '+stale)
  assert.ok(stylePoints('counter',{})>stylePoints('jab',{}))
  for (const name of Object.keys(ATTACKS)) assert.ok(MOVE_NAMES[name],name)
})

test('dodge grades, throwable rules, trip line, gadget charges', () => {
  assert.equal(dodgeGrade(.1,3),'perfect')
  assert.equal(dodgeGrade(.3,3),'good')
  assert.equal(dodgeGrade(.6,3),null,'early dodge is just a roll')
  assert.equal(dodgeGrade(.1,12),null,'too far for a melee tell')
  assert.equal(dodgeGrade(.1,12,'gunner'),'perfect')
  const brawler={kind:'brawler',hp:60,state:'chase',webbed:0}
  assert.ok(!throwableEnemy(brawler),'healthy brawler cannot be grabbed')
  assert.ok(throwableEnemy({...brawler,state:'webbed',webbed:1.2}))
  assert.ok(throwableEnemy({...brawler,hp:20}))
  const shield={kind:'shield',hp:20,state:'chase',webbed:0}
  assert.ok(!throwableEnemy(shield),'shield up: no grab')
  assert.ok(throwableEnemy({...shield,state:'webbed',webbed:2}))
  assert.ok(!throwableEnemy({kind:'brute',hp:10,state:'stagger',webbed:0}))
  assert.ok(throwableEnemy({kind:'brute',hp:10,state:'knockdown',webbed:0}))
  const mine={x:0,y:0,z:2,x1:-1.7,z1:2,x2:1.7,z2:2}
  assert.ok(tripTrigger({hp:50,state:'chase',x:.4,y:0,z:2.6},mine))
  assert.ok(!tripTrigger({hp:50,state:'chase',x:.4,y:0,z:6},mine))
  assert.ok(!tripTrigger({hp:50,state:'launched',x:0,y:0,z:2},mine))
  assert.equal(GADGETS.impact.max,3); assert.equal(GADGETS.trip.max,2)
  assert.equal(PROP_KINDS.length,5)
})

test('attack choice: air combo, slam, wall web-strike only', () => {
  const base={buffered:'attack',grounded:false,mode:'air',speed:0,vy:1,
    dive:false,crouch:false,focus:0,height:3,counterWindow:false,
    targetDist:2,targetWebbed:false}
  assert.equal(chooseAttack(base),'airJab')
  assert.equal(chooseAttack({...base,crouch:true}),'airJab','no meteor')
  assert.equal(chooseAttack({...base,vy:-12}),'groundPound')
  assert.equal(chooseAttack({...base,buffered:'heavy'}),'launcher')
  assert.equal(ATTACKS.airCross.next,'airKick')
  assert.equal(ATTACKS.airKick.next,'airJab')
  assert.equal(chooseAttack({...base,mode:'wall',wall:true,ceiling:false}),
    'webStrike')
  assert.equal(chooseAttack({...base,mode:'wall',targetDist:null}),null)
  // No context reaches a legacy move.
  for (const buffered of ['attack','heavy'])
    for (const mode of ['ground','air','swing','wall'])
      for (const targetDist of [null,2,9,20]) {
        const got=chooseAttack({...base,buffered,mode,targetDist,
          grounded:mode==='ground',counterWindow:false,focus:100})
        assert.ok(got===null||CORE_ATTACKS.includes(got),
          `${buffered}/${mode}/${targetDist} -> ${got}`)
      }
})

test('sim: excess inputs are inert, core press travels (root motion)', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:6},'mugging')
  assert.equal(c.props.length,0,'no throwable props gathered')
  const target=isolate(c,'brawler')
  target.x=0; target.z=6; target.cooldown=99; motor.yaw=0
  const hp0=target.hp
  // Throw/gadget/trip presses do nothing, on any device naming.
  step({throwDown:true}); step({gadgetDown:true}); step({tripDown:true})
  step({gadgetDown:true,crouch:true}); step({},40)
  assert.equal(c.attack,null,'no legacy attack started')
  assert.equal(target.hp,hp0,'nobody hurt by removed moves')
  assert.equal(c.mines.length,0); assert.equal(c.stats.throws,0)
  assert.equal(c.stats.gadgets,0)
  c.clear()
  // Point-blank jab still steps in (recoil then surge), hook floors.
  c.spawnNow({x:0,y:-19.05,z:1.7},'mugging')
  const t=isolate(c,'brawler'); t.hp=999; t.cooldown=99
  motor.position.set(0,-19.05,0); motor.velocity.set(0,0,0); motor.yaw=0
  t.x=0; t.z=1.7; t.y=-19.05
  const z0=motor.position.z
  step({attackDown:true,attack:true})
  step({},14) // through the hit frame
  assert.ok(motor.position.z-z0>.18,
    'jab root motion travelled: '+(motor.position.z-z0).toFixed(2)+'m')
  assert.ok(t.hp<999,'jab connected')
  // Whiff with nobody in range still moves the body.
  c.clear(); motor.position.set(0,-19.05,0); motor.velocity.set(0,0,0)
  step({attackDown:true,attack:true}); step({},16)
  assert.ok(motor.position.z>.15,'whiff steps toward aim: '+motor.position.z)
  // Full string: hook knocks a brawler down with real knockback.
  c.spawnNow({x:0,y:-19.05,z:1.7},'mugging')
  const b=isolate(c,'brawler'); b.cooldown=99
  motor.position.set(0,-19.05,0); motor.velocity.set(0,0,0); motor.yaw=0
  let sawHook=false, hookZ=null
  for (let i=0;i<220;i++) {
    if (b.state!=='knockdown'&&b.state!=='down') {
      b.x=motor.position.x; b.z=motor.position.z+1.7; b.y=-19.05
    }
    step({attackDown:i%20===0,attack:i%20===0})
    if (c.attack?.name==='hook'&&!sawHook) { sawHook=true; hookZ=b.z }
    if (sawHook&&b.state==='knockdown') break
  }
  assert.ok(sawHook,'combo reached hook')
  assert.equal(b.state,'knockdown','hook floors the brawler')
  step({},30)
  assert.ok(b.z>hookZ+.5,'knockback slide travelled: '+(b.z-hookZ).toFixed(2))
  c.clear()
})

test('sim: thugs are hero figures with varied kit', () => {
  const {c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:8},'armsDeal')
  step({},5)
  const specs=c.enemies.map(e=>e.fig.spec)
  assert.ok(specs.every(sp=>sp.hero&&sp.menace),'hero menace figures')
  assert.ok(new Set(specs.map(sp=>sp.top)).size>=2,'varied tops')
  assert.ok(new Set(specs.map(sp=>sp.hairStyle)).size>=2,'varied hair')
  assert.ok(new Set(specs.map(sp=>sp.skin)).size>=2,'varied skin')
  assert.ok(specs.every(sp=>sp.height>1.6&&sp.height<2.15),'human heights')
  const brute=c.enemies.find(e=>e.kind==='brute')
  const brawler=c.enemies.find(e=>e.kind==='gunner')
  assert.ok(brute.fig.group.scale.y>brawler.fig.group.scale.y*1.08,
    'brute silhouette survives the per-tick pulse scale: '+
    brute.fig.group.scale.y.toFixed(2)+' vs '+brawler.fig.group.scale.y.toFixed(2))
  assert.ok(brute.fig.group.scale.x>brawler.fig.group.scale.x*1.2,
    'brute build reads wide')
  c.clear()
})

test('sim: graded perfect dodge, air launcher and slam', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:3},'mugging')
  const e0=isolate(c,'brawler')
  e0.x=0; e0.z=3; e0.state='windup'; e0.attackName='jab'
  e0.windup=e0.windupTotal=.6 // early: no slow-mo
  step({dodge:true}); step({},5)
  assert.equal(c.slowMo,0,'early dodge earns nothing')
  assert.equal(c.counterWindow,0)
  e0.state='windup'; e0.windup=.12 // last moment: perfect
  step({}); step({dodge:true})
  assert.ok(c.slowMo>.8,'perfect slow-mo: '+c.slowMo)
  assert.ok(c.counterWindow>.8)
  assert.equal(c.stats.perfectDodges,1)
  assert.match(c.note,/PERFECT DODGE/)
  const hpC=e0.hp
  step({attackDown:true,attack:true})
  assert.equal(c.attack?.name,'counter','counter out of the dodge')
  step({},60)
  assert.ok(e0.hp<hpC-15,'counter hits hard: '+hpC+' -> '+e0.hp)
  c.clear()
  // Air heavy relaunches; fast fall slams.
  c.spawnNow({x:0,y:-19.05,z:2},'mugging')
  const t=isolate(c,'brawler')
  motor.action.mode='air'; motor.position.set(0,-16.5,0)
  motor.velocity.set(0,1,0); motor.yaw=0
  t.x=0; t.z=1.8; t.y=-16.6; t.cooldown=99
  step({heavyDown:true})
  assert.equal(c.attack?.name,'launcher')
  step({},30)
  assert.ok(t.hp<t.maxHp,'air launcher connected')
  step({},50)
  motor.position.set(0,-10,0); motor.velocity.set(0,-12,0)
  t.x=0; t.z=1.6; t.y=-19.05; t.state='chase'
  const hp1=t.hp
  step({attackDown:true,attack:true,crouch:true})
  assert.equal(c.attack?.name,'groundPound','fast fall slams, no meteor')
  for (let i=0;i<90&&motor.position.y>-19.05;i++) {
    motor.velocity.y-=22/60; step({})
    if (motor.position.y<=-19.05) motor.action.mode='land'
  }
  step({},20)
  assert.ok(t.hp<hp1,'slam landed: '+hp1+' -> '+t.hp)
  motor.action.mode='ground'
  c.clear()
})

test('tutorial prompts name the device in use and advance on action', () => {
  assert.deepEqual(TUTORIAL_STEPS,
    ['approach','attack','dodge','web','focus'])
  assert.match(tutorialText('attack','keyboard'),/J/)
  assert.match(tutorialText('attack','touch'),/ATTACK button/)
  assert.match(tutorialText('dodge','touch'),/DODGE button/)
  assert.match(tutorialText('web','keyboard'),/K/)
  assert.equal(btnLabel('web','touch'),'the WEB button')
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:8},'mugging')
  c.enemies.forEach(e=>{e.cooldown=99})
  assert.equal(c.tutorial.step,'approach')
  step({device:'touch'},5) // crime ahead, not yet aggro at 8m... aggro <20m
  assert.equal(c.tutorial.step,'attack')
  assert.match(c.tutorial.text,/ATTACK button/)
  // Combo two hits on a parked target to clear the attack step.
  const e0=c.enemies[0]; e0.x=0; e0.z=1.8; e0.y=-19.05; e0.hp=999
  motor.yaw=0
  for (let i=0;i<240&&c.tutorial?.step==='attack';i++) {
    e0.x=motor.position.x; e0.z=motor.position.z+1.8; e0.y=-19.05
    step({device:'touch',attackDown:i%24===0,attack:true})
  }
  assert.equal(c.tutorial.step,'dodge')
  step({device:'touch',dodge:true}); step({device:'touch'},3)
  assert.equal(c.tutorial.step,'web')
  step({device:'touch',webDown:true}); step({device:'touch'},3)
  assert.equal(c.tutorial.step,'focus')
  c.clear()
})

test('tutorial is skipped once seen, trip input inert, reduced shake reads settings', () => {
  const motor={position:new T.Vector3(0,-19.05,0),velocity:new T.Vector3(),
    yaw:0,action:{mode:'ground'}}
  const settings={combatTutorial:true,reducedShake:true,firstPerson:true,
    set(k,v){this[k]=v}}
  const c=createCombat({scene:new T.Scene(),camera:new T.PerspectiveCamera()},
    {motor,settings,hurt:()=>{},heal:()=>0})
  assert.equal(c.tutorial,null,'seen tutorial stays gone')
  assert.equal(c.reducedShake,true)
  c.spawnNow({x:0,y:-19.05,z:8},'mugging')
  c.enemies.forEach(e=>{e.x=e.homeX=60;e.z=e.homeZ=60;e.cooldown=99})
  c.before(1/60,{tripDown:true,device:'touch'},true)
  c.step(1/60,motor.position,true)
  assert.equal(c.mines.length,0,'trip input is out of the core set')
  assert.equal(c.stats.trips,0)
  c.clear()
  // Settings round-trip for the new accessibility/tutorial keys.
  const store={v:null,getItem(){return this.v},setItem(k,v){this.v=v}}
  const s=createExpansionSettings(store)
  assert.equal(s.reducedShake,false); assert.equal(s.combatTutorial,false)
  assert.equal(s.toggleReducedShake(),true)
  s.set('combatTutorial',true)
  const s2=createExpansionSettings(store)
  assert.equal(s2.reducedShake,true); assert.equal(s2.combatTutorial,true)
  s2.set('reducedShake','bogus'); assert.equal(s2.reducedShake,false)
})

test('soft lock reads the aim cone: FP tighter, sticky, close 360', () => {
  const p={x:0,y:0,z:0}
  const ahead={x:0,y:0,z:9,hp:50,state:'chase'}
  const behind={x:0,y:0,z:-6,hp:50,state:'chase'}
  const side={x:8,y:0,z:2,hp:50,state:'chase'} // ~76 degrees off aim
  // First person: crosshair cone only -- behind/side do not lock.
  assert.equal(pickTarget([behind,side],p,0,16,{firstPerson:true}),null)
  assert.equal(pickTarget([behind,ahead],p,0,16,{firstPerson:true}),ahead)
  // Third person takes the wider camera cone.
  assert.equal(pickTarget([side],p,0,16,{}),side)
  // A brawl circling close behind still answers in FP.
  const close={x:0,y:0,z:-2.8,hp:50,state:'chase'}
  assert.equal(pickTarget([close],p,0,16,{firstPerson:true}),close)
  // Sticky lock wins over a marginally better-scored rival.
  const rival={x:.4,y:0,z:7,hp:50,state:'chase'}
  assert.equal(pickTarget([ahead,rival],p,0,16,{firstPerson:true}),rival)
  assert.equal(pickTarget([ahead,rival],p,0,16,
    {firstPerson:true,sticky:ahead}),ahead)
  // Lens yaw converts to body-convention aim (forward sin/cos).
  assert.ok(Math.abs(Math.sin(lensAimYaw(0)))<1e-9)
  assert.ok(Math.cos(lensAimYaw(0))<-0.99,'lens 0 looks down -z')
  // Leash clamp keeps points on the circle.
  const c=clampToLeash(100,0,{x:0,z:0},LEASH.soft)
  assert.ok(Math.abs(Math.hypot(c.x,c.z)-LEASH.soft)<1e-9)
  assert.deepEqual(clampToLeash(3,4,{x:0,z:0}),{x:3,z:4})
})

test('sim FP/TP: strafing body cannot rotate attacks off the aim', () => {
  // Regression: targeting read motor.yaw, which the motor re-faces
  // toward movement intent every tick. Strafing in FP (or holding a
  // direction in TP) rotated strikes away from the crosshair/camera
  // between press and hit frame -- QA bot: 0 kills, chased far.
  for (const firstPerson of [true,false]) {
    const motor={position:new T.Vector3(0,-19.05,0),
      velocity:new T.Vector3(),yaw:Math.PI/2,action:{mode:'ground'}}
    let aimYaw=0 // camera looks +z the whole fight
    const c=createCombat({scene:new T.Scene(),camera:new T.PerspectiveCamera()},
      {motor,settings:{firstPerson,combatTutorial:true,set(){}},
       hurt:()=>{},aim:()=>aimYaw})
    c.spawnNow({x:0,y:-19.05,z:7},'mugging')
    let lockSeen=false
    for (let i=0;i<60*45&&c.encounter;i++) {
      const p=motor.position
      const t=c.enemies.filter(e=>e.hp>0)
        .sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0]
      if (t) {
        aimYaw=Math.atan2(t.x-p.x,t.z-p.z) // player tracks with the lens
        const dx=t.x-p.x,dz=t.z-p.z,d=Math.hypot(dx,dz)
        // Strafe perpendicular while closing: intent is sideways.
        const want=d>2?6.5:0
        motor.velocity.x+=(dx/Math.max(d,.01)*want-motor.velocity.x)*.2
        motor.velocity.z+=(dz/Math.max(d,.01)*want-motor.velocity.z)*.2
      }
      const press=i%20===0
      c.before(1/60,{attackDown:press,attack:press,
        webDown:i%150===75},true)
      if (c.lockedTarget) lockSeen=true
      // The motor re-faces the body toward strafe intent each tick,
      // exactly as face(intent) does in the real motor.
      motor.yaw=aimYaw+Math.PI/2
      motor.position.addScaledVector(motor.velocity,1/60)
      motor.position.y=-19.05
      c.step(1/60,motor.position,true)
    }
    assert.ok(lockSeen,(firstPerson?'FP':'TP')+' lock acquired')
    assert.ok(c.kills>0,(firstPerson?'FP':'TP')+
      ' bot kills while strafing: '+c.kills)
    c.clear()
  }
})

test('sim leash: gang holds its turf, waves run in inside it', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:10},'robbery')
  step({},60) // aggro, gang closes in
  assert.equal(c.encounter.aggro,true)
  // Player kites to the leash edge: enemies fight at the boundary,
  // slots clamped inside the soft circle.
  motor.position.set(0,-19.05,38)
  let maxCentre=0
  for (let i=0;i<60*6;i++) { step({})
    for (const e of c.enemies) if (e.hp>0)
      maxCentre=Math.max(maxCentre,Math.hypot(e.x,e.z-10)) }
  assert.ok(maxCentre<LEASH.soft+3.5,
    'enemies stay on turf while kited: '+maxCentre.toFixed(1))
  // Player leaves altogether: deaggro, gang walks home, no chase.
  motor.position.set(0,-19.05,140)
  step({},60*8)
  assert.equal(c.encounter.aggro,false,'leash release deaggros')
  for (const e of c.enemies) if (e.hp>0)
    assert.ok(Math.hypot(e.x,e.z-10)<LEASH.hard,
      'nobody chased across the map: '+Math.hypot(e.x,e.z-10).toFixed(1))
  assert.match(c.note,/HOLDS ITS TURF/)
  // Reinforcements spawn inside the leash even with the player far
  // (but still on the turf edge, so the fight is live).
  motor.position.set(0,-19.05,44); step({},30)
  assert.equal(c.encounter.aggro,true,'re-aggro on return')
  for (const e of c.enemies) { e.hp=0; e.state='down' }
  step({},180)
  assert.equal(c.encounter.wave,1)
  for (const e of c.enemies) if (e.hp>0)
    assert.ok(Math.hypot(e.x,e.z-10)<LEASH.soft,
      'wave spawned inside leash: '+Math.hypot(e.x,e.z-10).toFixed(1))
  c.clear()
})

test('sim: focus heal by holding Web (touch/gamepad have no heavy)', () => {
  let healed = 0
  const sim = makeSim(amount => { healed += amount; return amount })
  // Bank focus through a stopped crime's reward (hideout pays 85).
  sim.c.spawnNow({x:0,y:-19.05,z:6},'hideout')
  for (let wave = 0; wave < 3; wave++) {
    for (const e of sim.c.enemies) if (e.hp > 0) { e.hp = 0; e.state = 'down' }
    sim.step({},150)
  }
  assert.ok(sim.c.focus >= 50, 'crime reward banked focus: '+sim.c.focus)
  const before = sim.c.focus
  sim.step({webShot:true},40) // hold Web .66 s
  assert.equal(sim.c.stats.heals,1,'hold-Web healed once')
  assert.equal(healed,40)
  assert.ok(Math.abs(sim.c.focus-(before-50)) < 2,'spent 50 focus')
  sim.step({webShot:true},40)
  assert.equal(sim.c.stats.heals,1,'latched for the whole hold')
  sim.step({},5)
  sim.step({webShot:true},40)
  assert.equal(sim.c.stats.heals,2,'re-arms after release')
})

test('sim: long web-strike lands on arrival past the old hit clock', () => {
  const {motor,c,step} = makeSim()
  c.spawnNow({x:0,y:-19.05,z:14},'mugging')
  const target = isolate(c,'brawler')
  target.x = target.homeX = 0; target.z = target.homeZ = 14
  target.cooldown = 99
  motor.yaw = 0
  const hp = target.hp
  step({attackDown:true,attack:true},2)
  assert.equal(c.attack?.name,'webStrike')
  step({},70) // zip at 22 m/s covers 14 m in ~.64 s
  assert.ok(target.hp < hp,
    `web-strike from 14 m connected (hp ${hp} -> ${target.hp})`)
  c.clear()
})

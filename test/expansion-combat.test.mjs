import test from 'node:test'
import assert from 'node:assert/strict'
import {ATTACKS,COMBO,CORE_ATTACKS,stepProfile,poseEnvelope,attackPhase,pickTarget,inHitArc,enemyDamage,
  canChain,chooseAttack,crimeSpot,relativeBearing,createCombat,
  LEASH,clampToLeash,lensAimYaw,
  ENEMY_KINDS,ENEMY_ATTACKS,CRIMES,crimeKeys,createCrimeRotation,
  crimeBrief,CRIME_THREATS,cappedFocusGain,focusGainLabel,
  DEFEND,crimeObjective,huntersForWave,witnessBonus,defendHudLine,
  kindAttack,shieldBlocks,poiseDamage,
  assignSlots,SLOT_ANGLES,styleRank,stylePoints,dodgeGrade,throwableEnemy,
  GADGETS,tripTrigger,PROP_KINDS,MOVE_NAMES,thugTraits,
  THUG_HAIR_BY_KIND,THUG_GEAR_BY_KIND,
  TUTORIAL_STEPS,tutorialText,btnLabel,REACTIONS,reactionFor,whooshFor,
  stepDistance,stepSpeed,lungeSpeed,combatCameraOffset,shakeOffset,counterPrompt,
  enemyStrikeHits,enemyTurnRate,tellRingRadius,tellRingArc,tellArcYaw,
  offscreenTell,
  pressingAttackers,waiterRadius,separationShares,
  shotLineBlocked,shotClipFraction}
  from '../src/expansion/combat.js'
import {geometry} from '../src/game/motion/geometry.js'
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

test('pose envelope is continuous at contact and at recovery end', () => {
  // Wind used to peak at the hit frame and drop 1->0 in one step,
  // teleporting TP joints, FP hand targets and the camera shoulder
  // on contact. Every channel now meets across the hit frame, wind
  // still peaks (mid-windup) and unwinds to 0 as the strike lands,
  // and dip holds through contact then settles to 0 with recovery.
  for (const name of CORE_ATTACKS) {
    const a=ATTACKS[name], hitU=a.hit/a.dur
    const before=poseEnvelope(name,hitU-1e-9), at=poseEnvelope(name,hitU)
    for (const key of Object.keys(at))
      assert.ok(Math.abs(at[key]-before[key])<1e-6,
        name+' '+key+' jumps at contact: '+before[key]+' -> '+at[key])
    assert.equal(at.wind,0,name+' wind unwound by contact')
    assert.equal(at.strike,1,name+' strike peak unchanged at contact')
    assert.ok(poseEnvelope(name,hitU/2).wind>.99,name+' wind still peaks')
    assert.equal(at.dip,a.dip,name+' dip holds through contact')
    const end=poseEnvelope(name,1)
    assert.ok(Math.abs(end.dip)<1e-9&&Math.abs(end.twist)<1e-9&&
      Math.abs(end.lean)<1e-9,name+' settles to guard, no end pop')
    // No 60 fps step anywhere in the move is a teleport: the old
    // envelope moved wind by ~1.0 and twist by up to ~.97 in a frame.
    let windStep=0,twistStep=0
    for (let age=0;age+1/60<=a.dur;age+=1/240) {
      const p=poseEnvelope(name,age/a.dur)
      const q=poseEnvelope(name,(age+1/60)/a.dur)
      windStep=Math.max(windStep,Math.abs(q.wind-p.wind))
      twistStep=Math.max(twistStep,Math.abs(q.twist-p.twist))
    }
    assert.ok(windStep<.4,name+' wind frame step '+windStep)
    assert.ok(twistStep<.5,name+' twist frame step '+twistStep)
  }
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
  assert.equal(s.animLab,'hybrid','best-per-move mix is the default')
  assert.equal(s.cycle('animLab'),'mixamo')
  assert.equal(s.cycle('animLab'),'supavoxel')
  assert.equal(s.cycle('animLab'),'stride')
  assert.equal(s.cycle('animLab'),'hybrid')
  assert.deepEqual(ANIM_LABS,['hybrid','mixamo','supavoxel','stride'])
  s.set('animLab','bogus'); assert.equal(s.animLab,'hybrid')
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

function makeSim(heal=()=>0,geo=null) {
  const motor={position:new T.Vector3(0,-19.05,0),velocity:new T.Vector3(),
    yaw:0,action:{mode:'ground'},...(geo?{geo}:{})}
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

test('crime briefings name scope and threats, derived from the waves', () => {
  // Scope pinned exactly: the briefing is informational only, so the
  // wave sizes and focus rewards it describes must not have moved.
  const scope={mugging:[5,25],robbery:[7,40],witness:[7,55],
    armsDeal:[7,60],hideout:[11,85]}
  const lines=new Set()
  for (const [key,crime] of Object.entries(CRIMES)) {
    const brief=crimeBrief(key)
    assert.equal(brief.total,crime.waves.flat().length,key+' total')
    assert.equal(brief.waves,crime.waves.length,key+' waves')
    assert.deepEqual([brief.total,crime.reward],scope[key],key+' scope/reward')
    // Threats are exactly the distinct-answer kinds present, worst first.
    assert.deepEqual(brief.threats,
      CRIME_THREATS.filter(k=>crime.waves.flat().includes(k)),key+' threats')
    assert.equal(brief.objective,crimeObjective(key),key+' objective')
    assert.match(brief.line,new RegExp(brief.objective==='defend'
      ? `^DEFEND THE WITNESS · ${brief.waves} WAVES · ${brief.total} HOSTILES`
      : `^CLEAR ${brief.waves} WAVES · ${brief.total} HOSTILES`),key+' line')
    lines.add(brief.line)
  }
  assert.equal(lines.size,Object.keys(CRIMES).length,
    'every crime type briefs differently')
  assert.deepEqual(crimeBrief('mugging').threats,['gunner'],
    'mugging warns about the gunner only')
  assert.deepEqual(crimeBrief('hideout').threats,['brute','shield','gunner'])
  assert.equal(crimeBrief('bogus').line,crimeBrief('mugging').line,
    'unknown type briefs as a mugging, like the XP fallback')
  // Wired in: spawn note and encounter carry the brief before aggro.
  const {c}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:38},'hideout')
  assert.equal(c.encounter.aggro,false,'briefed from outside the turf')
  assert.equal(c.encounter.brief,crimeBrief('hideout').line)
  // The atlas marker carries the same brief under its name, so the
  // map briefs the fight before the marker is picked; the name
  // itself stays short for the HUD guide label.
  const marker=mapPlaces().find(p=>p.kind==='crime')
  assert.equal(marker.name,'Gang hideout in progress')
  assert.equal(marker.brief,crimeBrief('hideout').line)
  assert.match(c.note,/^GANG HIDEOUT IN PROGRESS — CLEAR 3 WAVES · 11 HOSTILES · WATCH: BRUTE \+ SHIELD \+ GUNNER — FOLLOW THE RED MARKER$/)
  c.clear()
  c.spawnNow({x:0,y:-19.05,z:38},'mugging')
  assert.match(c.note,/^MUGGING IN PROGRESS — CLEAR 2 WAVES · 5 HOSTILES · WATCH: GUNNER — FOLLOW THE RED MARKER$/)
  c.clear()
})

test('focus notes claim only what lands under the cap', () => {
  // Nominal awards are unchanged; the claim is the capped gain.
  assert.equal(cappedFocusGain(0,25),25)
  assert.equal(cappedFocusGain(90,85),10,'overflow past 100 is not gained')
  assert.equal(cappedFocusGain(100,8),0,'a full bar gains nothing')
  assert.equal(cappedFocusGain(16,85),84,'the hideout case: 16+85 caps at 100')
  assert.equal(cappedFocusGain(NaN,25),0)
  assert.equal(cappedFocusGain(-10,25),25,'never claims past the award')
  assert.equal(cappedFocusGain(50,0),0)
  assert.equal(focusGainLabel(0,25),'+25 FOCUS')
  assert.equal(focusGainLabel(90,85),'+10 FOCUS (CAPPED)')
  assert.equal(focusGainLabel(100,85),'+0 FOCUS (FULL)')
  // Fractional focus (hits pay fractions) floors, never rounds up
  // past what landed.
  assert.equal(focusGainLabel(89.7,25),'+10 FOCUS (CAPPED)')
  // Wired in: a hideout banks 8+8 from its waves, so its +85
  // reward really lands +84 and the stopped note says so, while
  // the bar still ends exactly full (no balance change).
  const {c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:6},'hideout')
  for (let wave=0;wave<3;wave++) {
    for (const e of c.enemies) if (e.hp>0) { e.hp=0; e.state='down' }
    step({},150)
    if (wave<2) assert.match(c.note,/REINFORCEMENTS \(\+8 FOCUS\)/,
      'wave note claims the full +8 while there is room: '+c.note)
  }
  assert.equal(c.encounter,null,'hideout stopped')
  assert.equal(c.focus,100,'bar ends full, as before')
  assert.match(c.note,/^GANG HIDEOUT STOPPED ✓ \+84 FOCUS \(CAPPED\)/,
    'stopped note claims the capped gain, not +85: '+c.note)
  // At a full bar the next crime's wave pays nothing and says so.
  c.spawnNow({x:0,y:-19.05,z:6},'mugging')
  step({},30) // aggro
  for (const e of c.enemies) { e.hp=0; e.state='down' }
  step({},150)
  assert.equal(c.focus,100)
  assert.match(c.note,/REINFORCEMENTS \(\+0 FOCUS \(FULL\)\)/,
    'wave note at a full bar claims nothing: '+c.note)
  c.clear()
})

test('crime rotation is a shuffle-bag: every type once per bag, no repeats', () => {
  const sorted=[...crimeKeys].sort()
  // Seeded source: whole bags, each a permutation of all types,
  // and no two consecutive draws alike -- bag boundaries included.
  let seed=123456789
  const seeded=()=>{ seed=(seed*1664525+1013904223)>>>0
    return seed/4294967296 }
  const rotation=createCrimeRotation(crimeKeys,seeded)
  const draws=Array.from({length:160},()=>rotation.next())
  for (let i=0;i<draws.length;i+=crimeKeys.length)
    assert.deepEqual(draws.slice(i,i+crimeKeys.length).sort(),sorted,
      'bag '+(i/crimeKeys.length)+' holds each crime once')
  for (let i=1;i<draws.length;i++)
    assert.notEqual(draws[i],draws[i-1],'no repeat at draw '+i)
  for (const key of crimeKeys)
    assert.equal(draws.filter(d=>d===key).length,
      draws.length/crimeKeys.length,key+' frequency kept')
  // Degenerate random sources still permute and never repeat.
  for (const random of [()=>0,()=>1,()=>NaN,()=>-.5]) {
    const r=createCrimeRotation(crimeKeys,random)
    const seq=Array.from({length:crimeKeys.length*3},()=>r.next())
    for (let i=0;i<seq.length;i+=crimeKeys.length)
      assert.deepEqual(seq.slice(i,i+crimeKeys.length).sort(),sorted)
    for (let i=1;i<seq.length;i++) assert.notEqual(seq[i],seq[i-1])
  }
  // Forced spawns count as that type's draw from the bag.
  const forced=createCrimeRotation(crimeKeys,seeded)
  assert.equal(forced.observe('hideout'),true)
  assert.equal(forced.remaining,crimeKeys.length-1)
  assert.deepEqual(
    Array.from({length:crimeKeys.length-1},()=>forced.next()).sort(),
    crimeKeys.filter(k=>k!=='hideout').sort(),
    'hideout not served again until the next bag')
  assert.equal(forced.observe('bogus'),false,'unknown type ignored')
  // Degenerate pools: duplicates collapse, empty and single behave.
  const pair=createCrimeRotation(['a','a','b'],()=>0)
  assert.deepEqual([pair.next(),pair.next(),pair.next(),pair.next()],
    ['a','b','a','b'])
  assert.equal(createCrimeRotation([],()=>0).next(),undefined)
  const single=createCrimeRotation(['only'],()=>0)
  assert.deepEqual([single.next(),single.next()],['only','only'])
  // Wired in: a forced crime is not repeated by the natural
  // rotation, which then serves the other types.
  const {c}=makeSim()
  const seen=[]
  c.spawnNow({x:0,y:-19.05,z:38},'hideout'); seen.push(c.encounter.type)
  c.clear()
  for (let i=0;i<crimeKeys.length-1;i++) {
    c.spawnNow({x:0,y:-19.05,z:38}); seen.push(c.encounter.type); c.clear()
  }
  assert.deepEqual([...seen].sort(),sorted,
    'forced + next naturals cover every crime once: '+seen)
})

test('defend objective: hunters, bonus and HUD line are derived', () => {
  assert.equal(crimeObjective('witness'),'defend')
  for (const key of crimeKeys.filter(k=>k!=='witness'))
    assert.equal(crimeObjective(key),'clear',key+' stays a clear crime')
  assert.equal(crimeObjective('bogus'),'clear')
  // Every defend wave fields exactly the hunter quota, light melee
  // only -- never a gunner shot or armoured slam on the witness.
  for (const wave of CRIMES.witness.waves) {
    const hunters=huntersForWave(wave)
    assert.equal(hunters.size,DEFEND.huntersPerWave,wave.join(','))
    for (const i of hunters)
      assert.ok(DEFEND.hunterKinds.includes(wave[i]),wave[i]+' may hunt')
  }
  assert.deepEqual([...huntersForWave(['gunner','shield','brute'])],[],
    'no light melee, no hunters')
  assert.equal(witnessBonus(DEFEND.witnessHp),DEFEND.bonusFocus)
  assert.equal(witnessBonus(0),0)
  assert.equal(witnessBonus(DEFEND.witnessHp/2),
    Math.round(DEFEND.bonusFocus/2))
  assert.equal(witnessBonus(9999),DEFEND.bonusFocus,'clamped')
  assert.match(defendHudLine({hp:120,maxHp:120}),/^WITNESS ▓{10} 100%$/)
  assert.match(defendHudLine({hp:30,maxHp:120}),/25% ⚠$/)
  assert.equal(defendHudLine(null),'')
  // Briefing/marker/spawn note all name the verb and the peel rule.
  const {c}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:38},'witness')
  assert.equal(c.encounter.objective,'defend')
  assert.equal(c.encounter.witness.hp,DEFEND.witnessHp)
  assert.match(c.note,/^WITNESS PROTECTION IN PROGRESS — DEFEND THE WITNESS · 2 WAVES · 7 HOSTILES · WATCH: GUNNER · HIT ATTACKERS TO PEEL THEM OFF — FOLLOW THE RED MARKER$/)
  const marker=mapPlaces().find(p=>p.kind==='crime')
  assert.equal(marker.name,'Witness protection in progress')
  assert.equal(marker.brief,crimeBrief('witness').line)
  assert.equal(c.enemies.filter(e=>e.huntsWitness).length,
    DEFEND.huntersPerWave,'wave 1 hunters flagged')
  c.clear()
  assert.ok(!mapPlaces().some(p=>p.kind==='crime'),'marker clears')
  // Clear crimes spawn no witness.
  c.spawnNow({x:0,y:-19.05,z:38},'mugging')
  assert.equal(c.encounter.witness,null)
  assert.ok(c.enemies.every(e=>!e.huntsWitness))
  c.clear()
})

test('sim: defend hunters wait for engagement, then beat the witness', () => {
  const {motor,c,step}=makeSim()
  // Approach: aggro triggers at 20 m, but the witness clock waits
  // until the player is actually in the fight.
  c.spawnNow({x:0,y:-19.05,z:18},'witness')
  step({},180)
  assert.equal(c.encounter.aggro,true,'gang turned at 18 m')
  assert.equal(c.encounter.engaged,false,'not engaged yet')
  assert.equal(c.encounter.witness.hp,DEFEND.witnessHp,
    'witness untouched while approaching')
  motor.position.z=8 // inside engageRadius of the centre (z=18)
  step({},30)
  assert.equal(c.encounter.engaged,true)
  const hp0=c.encounter.witness.hp
  step({},600)
  assert.ok(c.encounter.witness.hp<hp0-10,
    'hunters damage the witness: '+c.encounter.witness.hp)
  c.clear()
})

test('sim: hitting a hunter peels it onto the player', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:6},'witness')
  const hunter=c.enemies.find(e=>e.huntsWitness)
  for (const e of c.enemies) if (e!==hunter) {
    e.x=e.homeX=60; e.z=e.homeZ=60; e.cooldown=99 }
  hunter.x=0; hunter.z=1.7; hunter.yaw=Math.PI; hunter.cooldown=99
  step({attackDown:true,attack:true}); step({},20)
  assert.ok(hunter.peel>0,'landed hit peeled the hunter: '+hunter.peel)
  assert.ok(hunter.peel<=DEFEND.peelSeconds)
  // Peeled, it winds up on the player, not the witness.
  hunter.state='chase'; hunter.x=0; hunter.z=1.7; hunter.yaw=Math.PI
  hunter.cooldown=0; motor.position.set(0,-19.05,0); motor.yaw=0
  let target=null
  for (let i=0;i<240&&!target;i++) {
    step({})
    if (hunter.state==='windup') target=hunter.windupTarget
    if (hunter.state==='chase') { hunter.x=0; hunter.z=1.7 }
  }
  assert.equal(target,'player','peeled hunter attacks the player')
  c.clear()
})

test('sim: witness down fails the crime with no reward', () => {
  const {c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:6},'witness')
  // Neglect: idle in the fight, hunters work the witness down.
  // Balance bound: not instant, but inside one normal clear.
  let frames=0
  while (c.encounter&&frames<60*45) { step({}); frames++ }
  assert.equal(c.encounter,null,'crime ended')
  assert.ok(frames>60*6,'witness survives the opening: '+frames/60+'s')
  assert.ok(frames<60*30,'neglect fails promptly: '+frames/60+'s')
  assert.match(c.note,/WITNESS DOWN — THE GANG SCATTERS · NO REWARD/)
  assert.equal(c.crimesStopped,0,'no stopped credit')
  assert.ok(c.focus<CRIMES.witness.reward,
    'no reward paid: '+c.focus)
  assert.ok(!mapPlaces().some(p=>p.kind==='crime'),'marker cleared')
})

test('sim: stopping a defend crime pays reward plus witness bonus', () => {
  const {c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:6},'witness')
  step({},30) // engage
  for (let wave=0;wave<2;wave++) {
    for (const e of c.enemies) if (e.hp>0) { e.hp=0; e.state='down' }
    step({},150)
  }
  assert.equal(c.encounter,null,'crime stopped')
  assert.equal(c.crimesStopped,1)
  assert.match(c.note,/WITNESS PROTECTION STOPPED ✓/)
  assert.match(c.note,new RegExp(
    'WITNESS SAFE \\(BONUS \\+'+DEFEND.bonusFocus+'\\)'),
    'full-health witness pays the full bonus: '+c.note)
  assert.ok(c.focus>=CRIMES.witness.reward+DEFEND.bonusFocus,
    'reward + bonus landed: '+c.focus)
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
  // Kind identity + contrast: every thug carries its kind look and
  // outfit variant, and shirt/accent/shoes never match what they sit
  // against (which used to erase the shader stripes/pockets).
  for (const e of c.enemies) {
    assert.equal(e.fig.spec.kindLook, e.kind)
    assert.ok(e.fig.spec.lookVar >= 0 && e.fig.spec.lookVar <= 2)
    assert.notEqual(e.fig.spec.shirt, e.fig.spec.top)
    assert.notEqual(e.fig.spec.accent, e.fig.spec.top)
    assert.notEqual(e.fig.spec.accent, e.fig.spec.shirt)
    assert.notEqual(e.fig.spec.shoes, e.fig.spec.bottom)
    assert.ok(!(e.fig.spec.beard && e.fig.spec.stubble))
  }
  // Body hit-flash reaches the figure and the shield prop, then resets.
  const shield = c.enemies.find(e => e.kind === 'shield')
  shield.flash = 1; step({}, 1)
  assert.ok(shield.fig.mesh.material.emissiveIntensity > .25,
    'shield body flashes: ' + shield.fig.mesh.material.emissiveIntensity)
  assert.ok(shield.flashMats.length > 0 &&
    shield.flashMats.every(m => m.emissiveIntensity > .25),
    'shield prop flashes with the body')
  shield.flash = 0; step({}, 1)
  assert.equal(shield.fig.mesh.material.emissiveIntensity, 0,
    'flash emissive resets')
  assert.ok(shield.flashMats.every(m => m.emissiveIntensity === 0))
  c.clear()
})

test('thug traits are deterministic and kind-flavoured', () => {
  for (const kind of ['brawler','bat','gunner','shield','brute']) {
    assert.deepEqual(thugTraits(kind, 1234), thugTraits(kind, 1234),
      kind + ' deterministic')
    const hairs = new Set(), gears = new Set(), vars = new Set()
    for (let seed = 1; seed <= 400; seed++) {
      const t = thugTraits(kind, seed * 7919)
      hairs.add(t.hairStyle); gears.add(t.gear); vars.add(t.lookVar)
      assert.ok(THUG_HAIR_BY_KIND[kind].includes(t.hairStyle))
      assert.ok(THUG_GEAR_BY_KIND[kind].includes(t.gear))
      assert.ok(Math.abs(t.heightJitter) <= .03 &&
        Math.abs(t.buildJitter) <= .05, 'jitter bounded')
      assert.equal(t.capBack, kind === 'bat')
    }
    assert.ok(vars.size === 3, kind + ' all outfit variants occur')
    assert.ok(gears.size >= 3, kind + ' gear varies: ' + [...gears])
    if (kind === 'shield') {
      assert.ok(!gears.has(1), 'no beanie under the riot helmet')
      assert.ok([...hairs].every(h => ['bald','buzz','crop','bun'].includes(h)),
        'shield hair fits the helmet: ' + [...hairs])
    }
    if (kind === 'gunner')
      assert.ok([...hairs].every(h => ['cap','crop','buzz','bun','bald'].includes(h)),
        'gunner hair is tactical: ' + [...hairs])
    if (kind === 'brawler') assert.ok(hairs.size >= 8,
      'brawler keeps the full hair range: ' + [...hairs])
  }
  // Weighted tables actually bite: most gunners capped, most brutes bald.
  const frac = (kind, pred) => {
    let n = 0
    for (let seed = 1; seed <= 400; seed++)
      if (pred(thugTraits(kind, seed * 104729))) n++
    return n / 400
  }
  assert.ok(frac('gunner', t => t.hairStyle === 'cap') > .35, 'gunners capped')
  assert.ok(frac('brute', t => t.hairStyle === 'bald') > .35, 'brutes bald')
  assert.ok(frac('brawler', t => t.gear === 1 || t.gear === 3) > .55,
    'brawlers wrap their fists')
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
  // The tutorial cues name the whole cut-down set on every device:
  // air combo, ground pound and web-strike were taught nowhere in
  // play, and launcher/perfect dodge only as verbs ("launch",
  // "last moment"), so a first crime never named them.
  for (const device of ['keyboard','touch','gamepad']) {
    const said=TUTORIAL_STEPS.map(s=>tutorialText(s,device)).join('\n')
    for (const move of [/3-hit combo/,/launcher/,/air combo/,/ground pound/,
        /web-strike/,/web-shot/,/perfect dodge/,/counter/,/finisher/])
      assert.match(said,move,device+' '+move)
  }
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

test('per-move thug reactions scale and point the right way', () => {
  // Force ordering: jab small, hook/counter/finisher large.
  const f = n => reactionFor(n).force
  assert.ok(f('jab') < f('cross') && f('cross') < f('hook') &&
    f('hook') < f('counter') && f('counter') < f('finisher'),
    'jab<cross<hook<counter<finisher force')
  assert.ok(f('webShot') < f('jab'), 'web-shot is only a tug')
  // Twist: straight punches barely turn them, the hook wrenches.
  assert.ok(REACTIONS.jab.twist < REACTIONS.cross.twist &&
    REACTIONS.cross.twist < REACTIONS.hook.twist, 'twist ordering')
  // The combo alternates swing direction (left-right-left).
  assert.equal(REACTIONS.jab.swing, -REACTIONS.cross.swing)
  assert.equal(REACTIONS.cross.swing, REACTIONS.hook.swing)
  assert.equal(REACTIONS.airJab.swing, -REACTIONS.airCross.swing)
  // Fold sign separates the moves: launcher arches back, ground
  // pound and web-strike crumple forward.
  assert.ok(REACTIONS.launcher.fold < -1 && REACTIONS.launcher.snap > 1.2,
    'launcher chin-up arch')
  assert.ok(REACTIONS.groundPound.fold > 1 && REACTIONS.webStrike.fold > 0,
    'pound/web-strike fold forward')
  // Every core move has its own descriptor; legacy moves derive one.
  for (const name of CORE_ATTACKS) assert.ok(REACTIONS[name], name)
  assert.ok(reactionFor('roundhouse').force > 0, 'legacy fallback')
  // Guard/mass/hurt scaling: blocked and armoured shrink, brutes
  // shrug, hurt and webbed thugs react fuller. Visual only -- the
  // attack table itself is untouched.
  assert.ok(reactionFor('jab',{blocked:true}).force < f('jab') * .5)
  assert.ok(reactionFor('jab',{armoured:true}).force < f('jab'))
  assert.ok(reactionFor('hook',{mass:ENEMY_KINDS.brute.mass}).force <
    reactionFor('hook',{mass:ENEMY_KINDS.gunner.mass}).force)
  assert.ok(reactionFor('jab',{hurt:1}).force > f('jab'))
  assert.ok(reactionFor('jab',{webbed:true}).force > f('jab'))
})

test('whoosh pitch follows move force: light bright, heavy low', () => {
  // Every core move has its own whoosh; heavier = lower filter,
  // longer sweep, more gain, on the reaction force axis.
  for (const name of CORE_ATTACKS) {
    const w = whooshFor(name)
    assert.ok(w.f0 > w.f1 && w.f1 > 0 && w.dur > 0 && w.gain > 0, name)
  }
  assert.ok(whooshFor('airJab').f0 > whooshFor('jab').f0 &&
    whooshFor('jab').f0 > whooshFor('cross').f0 &&
    whooshFor('cross').f0 > whooshFor('hook').f0 &&
    whooshFor('hook').f0 > whooshFor('counter').f0 &&
    whooshFor('counter').f0 > whooshFor('finisher').f0,
    'whoosh bright-to-low across the combo')
  assert.ok(whooshFor('finisher').dur > whooshFor('jab').dur &&
    whooshFor('finisher').gain > whooshFor('jab').gain,
    'finisher sweep is longer and louder than a jab')
  // Enemy swings and unknowns still resolve to a sane whoosh.
  for (const name of ['bat','charge','slam','bash',undefined]) {
    const w = whooshFor(name)
    assert.ok(Number.isFinite(w.f0) && w.f0 > w.f1, String(name))
  }
  assert.ok(whooshFor('charge').f0 < whooshFor('bat').f0,
    'a charging brute whooshes lower than a bat swing')
})

test('root motion: step stops at striking distance, lunge is time-to-hit capped', () => {
  // Point-blank steps no longer end inside the body; a whiff steps.
  assert.equal(stepDistance('jab',.8),0)
  assert.ok(Math.abs(stepDistance('jab',1.2)-.15)<1e-9)
  assert.equal(stepDistance('jab',3),ATTACKS.jab.step)
  assert.ok(Math.abs(stepDistance('jab',null)-ATTACKS.jab.step*.7)<1e-9)
  assert.equal(stepDistance('webStrike',3),0)
  // Slow moves arrive at contact instead of lunging through:
  // finisher at 3 m barely lunges (its 1 m step does the closing),
  // at 5.5 m it lunges hard but under the table cap.
  assert.ok(lungeSpeed('finisher',3)<1.5,
    'finisher close lunge: '+lungeSpeed('finisher',3))
  const far=lungeSpeed('finisher',5.5)
  assert.ok(far>5&&far<=ATTACKS.finisher.lunge,'finisher far lunge: '+far)
  // Fast moves still get their table lunge from combo range, and
  // first person keeps its allowance; no closing needed, no lunge.
  assert.equal(lungeSpeed('jab',3.2),ATTACKS.jab.lunge)
  assert.ok(lungeSpeed('launcher',5,0,true)>=lungeSpeed('launcher',5))
  assert.equal(lungeSpeed('jab',1.6),0)
  assert.equal(lungeSpeed('webStrike',9),0)
})

test('step lending delivers the full profile step at any frame rate', () => {
  // The lent speed is clamped to [-4,15] m/s; the counter's profile
  // peaks at ~24 m/s, so the clamp binds. stepDone used to jump
  // straight to the wanted displacement under the clamp, discarding
  // the untravelled backlog: the counter delivered its full 1.1 m
  // step at 24 fps but only ~1.00 m at 60 and ~0.96 m at 240 -- the
  // same press travelled less the smoother the frame rate. Lending
  // now advances by what the clamped speed actually travels, so the
  // backlog carries over and the total is the profile's own, peak
  // lent speed still capped.
  assert.equal(stepSpeed(10,0,1/60),15,'forward clamp')
  assert.equal(stepSpeed(-10,0,1/60),-4,'recoil clamp')
  assert.ok(Math.abs(stepSpeed(.3,.1,1/60)-12)<1e-9,'unclamped is exact')
  for (const name of CORE_ATTACKS) {
    const a=ATTACKS[name]; if (!a.step) continue
    for (const fps of [24,30,60,120,240]) {
      const dt=1/fps; let done=0,peak=0
      for (let age=dt;age<=a.dur+1e-9;age+=dt) {
        const speed=stepSpeed(stepProfile(name,age)*a.step,done,dt)
        done+=speed*dt; peak=Math.max(peak,speed)
      }
      assert.ok(Math.abs(done-a.step)<1e-6,
        name+' @'+fps+'fps delivered '+done.toFixed(4)+' of '+a.step+'m')
      assert.ok(peak<=15,name+' @'+fps+'fps peak lent speed '+peak)
    }
  }
})

test('camera shouldering and shake are bounded, signed and calm-aware', () => {
  const wind={name:'hook',side:-1,twist:-.58,lean:-.12,dip:.11,strike:0}
  const hit={name:'hook',side:-1,twist:1.05,lean:.3,dip:0,strike:1}
  const w=combatCameraOffset(wind), h=combatCameraOffset(hit)
  assert.ok(w.side>0&&h.side<0,'coil off the strike side, drive through')
  assert.ok(h.forward>w.forward&&h.forward<.12,'strike pushes in, capped')
  assert.ok(w.up<0,'hips dip the lens')
  const fp=combatCameraOffset(hit,{firstPerson:true})
  const calm=combatCameraOffset(hit,{reduced:true})
  assert.ok(Math.abs(fp.side)<Math.abs(h.side),'FP takes a reduced share')
  assert.ok(Math.abs(calm.forward)<Math.abs(h.forward),'reduced softens')
  assert.deepEqual(combatCameraOffset(null),{side:0,forward:0,up:0,roll:0})
  const zip=combatCameraOffset({name:'webStrike',side:1,twist:.6,lean:.3,strike:1})
  assert.ok(zip.forward>h.forward,'zip pushes the lens with speed')
  // Shake: deterministic, bounded by the old jitter amplitudes.
  for (let t=0;t<2;t+=.013) {
    const o=shakeOffset(t,.8,.8,-1)
    assert.ok(Math.abs(o.x)<=.8*.09&&Math.abs(o.y)<=.8*.08+.8*.05)
    assert.equal(o.forward,.8*.22); assert.equal(o.side,-.8*.07)
    assert.deepEqual(o,shakeOffset(t,.8,.8,-1),'same time, same offset')
  }
  assert.ok(Object.values(shakeOffset(1,0,0)).every(v=>v===0))
})

test('counter prompt names the grade and drains', () => {
  assert.match(counterPrompt('perfect',1.3,1.3,'J'),/^PERFECT DODGE/)
  assert.match(counterPrompt('good',.85,.85,'J'),/^DODGE —/)
  assert.ok(counterPrompt('good',.85,.85).includes('●●●●●'))
  assert.ok(counterPrompt('good',.1,.85).includes('●○○○○'))
  assert.ok(counterPrompt('perfect',0,1.3).includes('○○○○○'))
})

test('sim: lunge+step reach, grounded brake, zip under skid braking', () => {
  const run=(dist,heavy=false,brake=0)=>{
    const {motor,c,step}=makeSim()
    c.spawnNow({x:0,y:-19.05,z:dist},'mugging')
    c.enemies.forEach((e,i)=>{e.cooldown=99
      if(i>0){e.x=e.homeX=60;e.z=e.homeZ=60}})
    const e=c.enemies[0]; e.kind='brawler'; e.hp=e.maxHp=75
    e.x=0; e.z=dist; e.homeX=0; e.homeZ=dist; motor.yaw=0
    const raw=step
    const braked=(input={},n=1)=>{for(let i=0;i<n;i++){raw(input)
      if(brake){const sp=Math.hypot(motor.velocity.x,motor.velocity.z)
        if(sp>0){const k=Math.max(0,sp-brake/60)/sp
          motor.velocity.x*=k; motor.velocity.z*=k}}}}
    braked(heavy?{heavyDown:true}:{attackDown:true,attack:true})
    for(let i=0;i<80;i++){braked({});e.x=0;e.z=dist;e.vx=0;e.vz=0;e.cooldown=99}
    return {motor,c,e}
  }
  // Jab from combo range lands in the arc and stops at the body,
  // not metres past it on residual lunge speed.
  const jab=run(3.2)
  assert.ok(jab.e.hp<75,'jab from 3.2 m connects')
  assert.ok(jab.motor.position.z>1&&jab.motor.position.z<2.6,
    'jab stops at striking distance: '+jab.motor.position.z)
  assert.ok(Math.hypot(jab.motor.velocity.x,jab.motor.velocity.z)<.2,
    'no residual run-through speed')
  // Launcher reaches 5 m (the step used to cancel its lunge and
  // whiff); from 6 m it whiffs short instead of running through.
  assert.ok(run(5,true).e.hp<75,'launcher from 5 m connects')
  const far=run(6,true)
  assert.equal(far.e.hp,75,'launcher from 6 m still whiffs')
  assert.ok(far.motor.position.z<4,'whiff stops short: '+far.motor.position.z)
  // Web-strike under ground skid braking (~84 m/s^2, motor.js):
  // the zip re-asserts its speed and still arrives from 14 m,
  // landing near the target instead of skidding metres past.
  const zip=run(14,false,84)
  assert.ok(zip.e.hp<75,'zip arrives under skid braking')
  assert.ok(zip.motor.position.z>9&&zip.motor.position.z<15.5,
    'zip lands on the target: '+zip.motor.position.z)
})

test('sim: dodge cancels through hit-stop, hit-stop never sticks', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:1.6},'mugging')
  c.enemies.forEach((e,i)=>{e.cooldown=99;if(i>0){e.x=60;e.z=60}})
  const e=c.enemies[0]; e.x=0; e.z=1.6
  step({attackDown:true,attack:true}); step({},8) // hit frame, freeze live
  assert.ok(e.hp<e.maxHp,'jab landed')
  step({dodge:true})
  assert.equal(c.attack,null,'dodge cancels on the hit frame')
  motor.velocity.set(0,0,5); step({},60)
  assert.ok(motor.velocity.z>2,
    'hit-stop ticked down with no attack: vel '+motor.velocity.z)
  c.clear()
})

test('sim: blocked kick halves, pound multi-hit shakes more, good dodge grades', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:1.7},'robbery')
  const shield=isolate(c,'shield')
  shield.x=0; shield.z=1.7; shield.yaw=Math.PI; shield.cooldown=99
  step({attackDown:true,attack:true})
  for(let i=0;i<12&&c.shake<=0;i++){step({});shield.x=0;shield.z=1.7}
  assert.ok(c.shake>0&&c.shake<=ATTACKS.jab.shake*.5,
    'blocked shake halved: '+c.shake)
  assert.ok(c.kick<=c.shake+.02,'blocked kick halved too: '+c.kick)
  c.clear()
  // Ground pound catching two bodies kicks past the single value.
  c.spawnNow({x:0,y:-19.05,z:2},'mugging')
  const es=c.enemies.slice(0,2)
  c.enemies.forEach((e,i)=>{e.cooldown=99;if(i>1){e.x=60;e.z=60}})
  es.forEach((e,i)=>{e.kind='brawler';e.hp=e.maxHp=500
    e.x=i?1.5:-1.5;e.z=1;e.y=-19.05})
  motor.action.mode='air'; motor.position.set(0,-14,0)
  motor.velocity.set(0,-12,0); motor.yaw=0
  step({attackDown:true,attack:true})
  assert.equal(c.attack?.name,'groundPound')
  for(let i=0;i<60&&es[0].hp>=500;i++){
    motor.velocity.y-=22/60; step({})
    es.forEach((e,j)=>{e.x=j?1.5:-1.5;e.z=1;e.y=-19.05;e.vx=0;e.vz=0})
    if(motor.position.y<=-19.05)motor.action.mode='land'
  }
  assert.ok(es.every(e=>e.hp<500),'pound caught both')
  assert.ok(c.kick>.7,'multi-hit kick past single: '+c.kick)
  motor.action.mode='ground'; c.clear()
  // A good (not perfect) dodge names its grade and window.
  c.spawnNow({x:0,y:-19.05,z:3},'mugging')
  const e0=isolate(c,'brawler')
  motor.position.set(0,-19.05,0); motor.velocity.set(0,0,0)
  e0.x=0; e0.z=3; e0.state='windup'; e0.attackName='jab'; e0.windup=.3
  step({dodge:true})
  assert.equal(c.counterGrade,'good')
  assert.ok(c.counterWindow>.7&&c.counterWindow<=.85)
  assert.match(c.note,/^DODGE —/)
  step({},70)
  assert.equal(c.counterWindow,0); assert.equal(c.counterGrade,null)
  c.clear()
})

test('sim: finisher contact payoff even when the brute survives', () => {
  const {motor,c,step}=makeSim()
  // Bank 100 focus from a stopped hideout, then finish a brute
  // from 4.5 m: it survives (95 base), but contact slow-mo lands.
  c.spawnNow({x:0,y:-19.05,z:6},'hideout')
  for(let w=0;w<3;w++){
    for(const e of c.enemies)if(e.hp>0){e.hp=0;e.state='down'}
    step({},150)
  }
  assert.equal(c.focus,100,'focus banked: '+c.focus)
  motor.position.set(0,-19.05,0); motor.velocity.set(0,0,0); motor.yaw=0
  c.spawnNow({x:0,y:-19.05,z:4.5},'armsDeal')
  const brute=isolate(c,'brute')
  brute.x=0; brute.z=4.5; brute.yaw=Math.PI; brute.cooldown=99
  const hp=brute.hp
  step({heavyDown:true})
  assert.equal(c.attack?.name,'finisher')
  let contactSlow=0
  for(let i=0;i<70;i++){
    step({}); brute.x=0; brute.z=4.5; brute.vx=0; brute.vz=0
    if(brute.hp<hp)contactSlow=Math.max(contactSlow,c.slowMo)
  }
  assert.ok(brute.hp<hp&&brute.hp>0,'brute survives the finisher')
  assert.ok(contactSlow>.25,'contact slow-mo: '+contactSlow)
  assert.ok(motor.position.z>1.5&&motor.position.z<4,
    'finisher arrived, did not pass through: '+motor.position.z)
  c.clear()
})

test('enemy strikes resolve inside their stated arc', () => {
  const cos = d => Math.cos(d*Math.PI/180)
  // Jab arc 1.5 rad = 43 degree half-angle: a sidestep to 50
  // degrees leaves it (the old dot>.3 check hit out to 72).
  assert.ok(enemyStrikeHits('jab',2,0,1),'dead ahead hits')
  assert.ok(enemyStrikeHits('jab',2,0,cos(40)))
  assert.ok(!enemyStrikeHits('jab',2,0,cos(50)),'sidestepped jab misses')
  assert.ok(!enemyStrikeHits('jab',3.2,0,1),'out of reach misses')
  assert.ok(!enemyStrikeHits('jab',2,3.5,1),'overhead misses')
  // Bat's wider arc catches what the jab cannot; slam is the full
  // circle; bash is narrower than the bat.
  assert.ok(enemyStrikeHits('bat',3,0,cos(60)))
  assert.ok(!enemyStrikeHits('bash',2.5,0,cos(60)))
  assert.ok(enemyStrikeHits('slam',3.4,0,-1),'slam hits behind')
  assert.ok(!enemyStrikeHits('slam',3.8,0,1))
  // Shot is an aim line: ~1 m lateral tolerance at range.
  assert.ok(enemyStrikeHits('shot',12,0,1),'settled laser hits')
  assert.ok(enemyStrikeHits('shot',12,0,cos(3)),'inside tolerance')
  assert.ok(!enemyStrikeHits('shot',12,0,cos(10)),
    'strafed off the line misses')
  assert.ok(!enemyStrikeHits('shot',28,0,1),'past shot reach')
  // Charge hits down its lane, not beside/behind the brute.
  assert.ok(enemyStrikeHits('charge',1.2,0,1))
  assert.ok(!enemyStrikeHits('charge',1.2,0,-.5),'already passed: no hit')
  assert.ok(!enemyStrikeHits('charge',2,0,1))
  // Balance untouched by the fairness pass.
  assert.deepEqual(Object.fromEntries(Object.entries(ENEMY_ATTACKS)
    .map(([n,a])=>[n,[a.windup,a.recover,a.dmg]])),{
    jab:[.46,.55,8],hook:[.58,.7,11],bat:[.7,.95,13],shot:[.82,.95,9],
    bash:[.6,.8,12],slam:[.78,1.25,17],charge:[.72,1.2,15]})
})

test('enemy turn rates: heavy kinds slow, windup commits', () => {
  assert.ok(enemyTurnRate('shield','chase')<
    enemyTurnRate('brawler','chase'),'shield can be flanked')
  assert.ok(enemyTurnRate('brute','chase')<
    enemyTurnRate('bat','chase'))
  assert.ok(enemyTurnRate('gunner','windup',0)>
    enemyTurnRate('brute','windup',0),'gunner tracks early')
  for (const kind of Object.keys(ENEMY_KINDS)) {
    assert.ok(enemyTurnRate(kind,'windup',0)>
      enemyTurnRate(kind,'windup',.5),kind+' tracking decays')
    assert.ok(enemyTurnRate(kind,'windup',.5)>
      enemyTurnRate(kind,'windup',1),kind+' commits')
    assert.equal(enemyTurnRate(kind,'windup',1),0,kind+' locked at strike')
    assert.ok(enemyTurnRate(kind,'recover')<
      enemyTurnRate(kind,'chase'),kind+' recover turns slower')
    assert.ok(enemyTurnRate(kind,'getup')<
      enemyTurnRate(kind,'chase'),kind+' getup turns slower')
  }
})

test('tell ring spans real reach, offscreen tells cover gunners', () => {
  assert.equal(tellRingRadius('bat',1),ENEMY_ATTACKS.bat.reach)
  assert.equal(tellRingRadius('slam',1),ENEMY_ATTACKS.slam.reach)
  assert.ok(tellRingRadius('jab',0)>ENEMY_KINDS.brawler.reach,
    'ring still outside start reach at the strike')
  assert.ok(tellRingRadius('jab',1)>tellRingRadius('jab',0),
    'ring still reads as a clock')
  assert.ok(tellRingRadius('shot',1)<3,'gunner ring stays local')
  assert.ok(offscreenTell(2.6,14,'gunner'),'gunner behind at band range')
  assert.ok(!offscreenTell(2.6,24,'gunner'),'too far to matter')
  assert.ok(offscreenTell(1.8,5,'brawler'),'side-behind melee')
  assert.ok(!offscreenTell(1.2,5,'brawler'),'in view: no vignette')
  assert.ok(!offscreenTell(2.8,12,'brawler'),'melee too far')
  assert.deepEqual(separationShares('charge','chase'),[0,1],
    'ally yields to a charge')
  assert.deepEqual(separationShares('chase','windup'),[1,0])
  assert.deepEqual(separationShares('windup','recover'),[0,0])
  assert.deepEqual(separationShares('chase','chase'),[.5,.5])
  for (const kind of Object.keys(ENEMY_KINDS))
    if (kind!=='gunner') assert.ok(waiterRadius(kind)>
      ENEMY_KINDS[kind].reach+1,kind+' waiter holds off striking range')
})

test('tell arc matches the stated strike arc, centred on facing', () => {
  // Sector attacks draw exactly their table arc, never a circle.
  for (const name of ['jab','hook','bat','bash','charge']) {
    assert.equal(tellRingArc(name),ENEMY_ATTACKS[name].arc,name)
    assert.ok(tellRingArc(name)<Math.PI*2,name+' is an arc, not a ring')
  }
  // Slam states a full circle (6.3 rad) and keeps one; the shot
  // states arc 0 (an aim line) and keeps its local clock circle,
  // as does an unknown name.
  assert.equal(tellRingArc('slam'),Math.PI*2,'slam stays a full circle')
  assert.equal(tellRingArc('shot'),Math.PI*2,'shot clock stays local')
  assert.ok(tellRingRadius('shot',1)<3,'shot clock is not a reach ring')
  assert.equal(tellRingArc('nope'),Math.PI*2)
  assert.equal(tellRingArc(null),Math.PI*2)
  // Balance untouched: the table the arc is read from is unchanged.
  assert.deepEqual(Object.fromEntries(Object.entries(ENEMY_ATTACKS)
    .map(([n,a])=>[n,[a.reach,a.arc]])),{
    jab:[2.9,1.5],hook:[3.0,2.1],bat:[3.5,2.4],shot:[27,0],
    bash:[3.1,1.7],slam:[3.6,6.3],charge:[12,1.2]})
  // Orientation: laid flat (rotation.x=PI/2, order YXZ), a torus
  // local angle a lands at world XZ angle a-rotation.y. The arc
  // centre must land on the facing (sin yaw, cos yaw) and both
  // ends exactly arc/2 away from it, for any facing.
  for (const name of ['jab','hook','bat','bash','charge','slam']) {
    const arc=tellRingArc(name)
    for (const yaw of [0,.7,Math.PI,-2.3,5.9]) {
      const rotY=tellArcYaw(name,yaw)
      const dir=a=>[Math.cos(a-rotY),Math.sin(a-rotY)] // world x,z
      const facing=[Math.sin(yaw),Math.cos(yaw)]
      const centre=dir(arc/2)
      assert.ok(Math.abs(centre[0]-facing[0])<1e-12&&
        Math.abs(centre[1]-facing[1])<1e-12,
        name+' centre on facing at yaw '+yaw)
      for (const end of [dir(0),dir(arc)]) {
        const dot=end[0]*facing[0]+end[1]*facing[1]
        assert.ok(Math.abs(dot-Math.cos(arc/2))<1e-12,
          name+' end at arc/2 from facing at yaw '+yaw)
      }
    }
  }
  assert.ok(Number.isFinite(tellArcYaw('jab',NaN)),'bad yaw still orients')
})

test('sim: winding tell draws the attack arc on the facing', () => {
  const {c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:3},'mugging')
  const e=isolate(c,'brawler')
  e.x=0; e.z=2; e.y=-19.05; e.yaw=.7
  e.state='windup'; e.attackName='jab'
  e.windup=.4; e.windupTotal=.46
  step({},2)
  assert.equal(e.tellRing.visible,true,'tell shows while winding')
  assert.equal(e.tellRing.geometry.parameters.arc,ENEMY_ATTACKS.jab.arc,
    'jab tell is its 1.5 rad arc, not a full circle')
  assert.equal(e.tellRing.rotation.order,'YXZ')
  assert.equal(e.tellRing.rotation.x,Math.PI/2,'arc lies flat')
  // End to end through the mesh matrix: the arc's centre point,
  // transformed to world, sits on the enemy's current facing
  // (tracking may have turned them during the stepped frames).
  e.tellRing.updateMatrix()
  const arc=ENEMY_ATTACKS.jab.arc
  const centre=new T.Vector3(Math.cos(arc/2),Math.sin(arc/2),0)
    .applyMatrix4(e.tellRing.matrix)
  const dx=centre.x-e.tellRing.position.x
  const dz=centre.z-e.tellRing.position.z
  const len=Math.hypot(dx,dz)
  assert.ok(Math.abs(dx/len-Math.sin(e.yaw))<1e-9&&
    Math.abs(dz/len-Math.cos(e.yaw))<1e-9,
    'arc centre on facing: '+dx/len+','+dz/len+' yaw '+e.yaw)
  assert.ok(Math.abs(len-tellRingRadius('jab',
    Math.max(0,e.windup/e.windupTotal)))<1e-9,'radius clock unchanged')
  // A different attack swaps the geometry instead of keeping a
  // stale arc; slam brings back the full circle it states.
  e.attackName='hook'; e.windup=.5; e.windupTotal=.58
  step({},1)
  assert.equal(e.tellRing.geometry.parameters.arc,ENEMY_ATTACKS.hook.arc,
    'hook tell swaps to its wider arc')
  e.attackName='slam'; e.windup=.7; e.windupTotal=.78
  step({},1)
  assert.equal(e.tellRing.geometry.parameters.arc,Math.PI*2,
    'slam tell is the full circle')
  c.clear()
})

test('pressers: in-view first, one from behind, waiters hold off', () => {
  const p={x:0,y:0,z:0}
  const mk=(kind,x,z,extra={})=>({kind,x,y:0,z,hp:50,state:'chase',
    cooldown:0,...extra})
  const front=mk('brawler',0,3), flank=mk('bat',3,0)
  const behind=mk('brawler',0,-2.5), behind2=mk('brawler',1,-3)
  const cooling=mk('brawler',0,2,{cooldown:5})
  const winding=mk('brawler',0,2,{state:'windup'})
  const gunner=mk('gunner',0,12), gunner2=mk('gunner',5,11)
  const all=[behind,behind2,flank,front,cooling,winding,gunner,gunner2]
  const press=pressingAttackers(all,p,0,{meleeQuota:2,gunnerQuota:1})
  assert.ok(press.has(front)&&press.has(flank),
    'in-view pressers before nearer behind attackers')
  assert.ok(!press.has(behind)&&!press.has(behind2))
  assert.ok(!press.has(cooling)&&!press.has(winding),
    'not ready, not pressing')
  assert.equal([...press].filter(e=>e.kind==='gunner').length,1,
    'one gunner presses')
  const press3=pressingAttackers(all,p,0,{meleeQuota:3,gunnerQuota:0})
  assert.equal([behind,behind2].filter(e=>press3.has(e)).length,1,
    'at most one presser from behind')
  const busy=pressingAttackers(all,p,0,
    {meleeQuota:3,gunnerQuota:0,behindBusy:true})
  assert.ok(!busy.has(behind)&&!busy.has(behind2),
    'no second behind attacker while one is committed')
  assert.equal(pressingAttackers(all,p,0,
    {meleeQuota:0,gunnerQuota:0}).size,0,'no free tokens, no pressers')
})

test('slots: heavy kinds claim the front, getup rejoins, gunners fan', () => {
  const p={x:0,y:0,z:0}
  const shield={kind:'shield',hp:50,state:'chase',x:3,z:3}
  const brawler={kind:'brawler',hp:50,state:'chase',x:0,z:2}
  const bat={kind:'bat',hp:50,state:'chase',x:-4,z:1}
  assignSlots([brawler,bat,shield],p,0)
  assert.ok(Math.abs(shield.slot)<=.55,
    'shield claims a front slot: '+shield.slot)
  assert.equal(new Set([shield,brawler,bat].map(e=>e.slotIndex)).size,3)
  // A getup enemy claims a rejoin slot instead of keeping a stale
  // one; the committed attacker keeps consuming theirs.
  const winding={kind:'brawler',hp:50,state:'windup',x:0,z:2}
  const rising={kind:'brawler',hp:50,state:'getup',x:0,z:-3}
  assignSlots([winding,rising],p,0)
  assert.ok(Number.isInteger(rising.slotIndex)&&
    rising.slotIndex!==winding.slotIndex,'getup claims its own slot')
  const g1={kind:'gunner',hp:50,state:'chase',x:0,z:12}
  const g2={kind:'gunner',hp:50,state:'chase',x:0,z:12}
  assignSlots([g1,g2],p,0)
  assert.ok(Math.abs(g1.slot-g2.slot)>.4,'gunners fan out: '+
    g1.slot+' vs '+g2.slot)
})

test('sim: sidestep leaves jab arc, strafe breaks shot, charge lane', () => {
  // Jab: aligned hits, late sidestep out of the arc misses.
  for (const [sidestep,shouldHit] of [[0,true],[2,false]]) {
    const sim=makeSim(); const {motor,c,step}=sim
    c.spawnNow({x:0,y:-19.05,z:3},'mugging')
    const e=isolate(c,'brawler')
    e.x=0; e.z=1.7; e.y=-19.05; e.yaw=Math.PI
    e.state='windup'; e.attackName='jab'; e.windup=.05; e.windupTotal=.46
    motor.position.set(sidestep,-19.05,0)
    step({},12)
    assert.equal(sim.hurtTotal>0,shouldHit,
      'jab sidestep '+sidestep+' hurt '+sim.hurtTotal)
    c.clear()
  }
  // Shot: aligned hits, strafing off the settled line misses.
  for (const [strafe,shouldHit] of [[0,true],[3,false]]) {
    const sim=makeSim(); const {motor,c,step}=sim
    c.spawnNow({x:0,y:-19.05,z:12},'robbery')
    const e=isolate(c,'gunner')
    e.x=0; e.z=12; e.y=-19.05; e.yaw=Math.PI
    e.state='windup'; e.attackName='shot'; e.windup=.05; e.windupTotal=.82
    motor.position.set(strafe,-19.05,0)
    step({},12)
    assert.equal(sim.hurtTotal>0,shouldHit,
      'shot strafe '+strafe+' hurt '+sim.hurtTotal)
    c.clear()
  }
  // Charge: down the committed lane; sidestepping the tell is safe
  // and the brute runs past instead of re-aiming at launch.
  for (const [sidestep,shouldHit] of [[0,true],[2.5,false]]) {
    const sim=makeSim(); const {motor,c,step}=sim
    c.spawnNow({x:0,y:-19.05,z:8},'armsDeal')
    const e=isolate(c,'brute')
    e.x=0; e.z=8; e.y=-19.05; e.yaw=Math.PI
    e.state='windup'; e.attackName='charge'; e.windup=.05; e.windupTotal=.72
    motor.position.set(sidestep,-19.05,0)
    step({},55)
    assert.equal(sim.hurtTotal>0,shouldHit,
      'charge sidestep '+sidestep+' hurt '+sim.hurtTotal)
    if (!shouldHit) assert.ok(e.z<2,'brute charged down its lane: z='+e.z)
    c.clear()
  }
})

test('gunner line of sight: cover blocks, low cover and trim do not', () => {
  const Y=-19.05
  const gun={x:0,y:Y,z:12}, chest={x:0,y:Y,z:0}
  const wall={x:0,y:Y+10,z:6,w:12,h:20,d:2,yaw:0,tag:'building'}
  const geoOf=shapes=>geometry({shapes},{x:0,y:Y,z:0})
  assert.ok(shotLineBlocked(geoOf([wall]),gun,chest),
    'building between gun and chest blocks')
  assert.ok(shotLineBlocked(geoOf([{...wall,yaw:.6,w:16}]),gun,chest),
    'rotated building blocks')
  assert.ok(!shotLineBlocked(geoOf([wall]),{...gun,x:10},{...chest,x:10}),
    'clear lane beside the building')
  assert.ok(!shotLineBlocked(geoOf([wall]),gun,{x:0,y:Y,z:7.6}),
    'player hugging the same face is not behind cover')
  // Car-cabin height blocks; a 1 m crate is shot over (the line
  // runs 1.45 -> 1.2, so it clears a 1 m top at mid-segment).
  assert.ok(shotLineBlocked(geoOf([{x:0,y:Y+.75,z:6,w:1.8,h:1.5,d:4.4,
    yaw:0,tag:'car'}]),gun,chest),'car blocks')
  assert.ok(!shotLineBlocked(geoOf([{x:0,y:Y+.5,z:6,w:2,h:1,d:1,
    yaw:0,tag:'prop'}]),gun,chest),'low crate is shot over')
  // Facade trim proud of the wall is not cover.
  assert.ok(!shotLineBlocked(geoOf([{x:0,y:Y+1.3,z:6,w:12,h:2,d:.3,
    yaw:0,tag:'trim',player:false}]),gun,chest),'trim does not block')
  // The tested segment is the drawn one: gun height to chest.
  let seg=null
  shotLineBlocked({occluded:(a,b)=>{seg=[a,b]; return true}},gun,chest)
  assert.deepEqual(seg,[{x:0,y:Y+1.45,z:12},{x:0,y:Y+1.2,z:0}])
  // Fail open without geo (sims/balance bot) or on a geo error.
  assert.equal(shotLineBlocked(null,gun,chest),false)
  assert.equal(shotLineBlocked(undefined,gun,chest),false)
  assert.equal(shotLineBlocked({occluded:()=>{throw new Error('x')}},
    gun,chest),false)
  // Laser/tracer clip: wall face at z=7 is 5 of the 12 m segment.
  const from={x:0,y:Y+1.45,z:12}, to={x:0,y:Y+1.2,z:0}
  const f=shotClipFraction(geoOf([wall]),from,to)
  assert.ok(Math.abs(f-5/12)<.01,'clips at the wall face: '+f)
  assert.equal(shotClipFraction(geoOf([]),from,to),1,'clear: unclipped')
  assert.equal(shotClipFraction(null,from,to),1,'no geo: unclipped')
  assert.equal(shotClipFraction({cast:()=>{throw new Error('x')}},
    from,to),1,'geo error: unclipped')
})

test('sim: gunner holds fire behind a building, cover breaks a tell', () => {
  const Y=-19.05
  const wall={x:0,y:Y+10,z:6,w:12,h:20,d:2,yaw:0,tag:'building'}
  const geo=()=>geometry({shapes:[wall]},{x:0,y:Y,z:0})
  // No line of sight: no windup at all over 3 s in band, no hurt.
  {
    const sim=makeSim(()=>0,geo()); const {motor,c,step}=sim
    c.spawnNow({x:0,y:Y,z:12},'robbery')
    const e=isolate(c,'gunner')
    e.x=0; e.z=12; e.y=Y; e.yaw=Math.PI; e.cooldown=0
    motor.position.set(0,Y,0)
    let wound=false
    for (let i=0;i<180;i++) { step({}); wound||=e.state==='windup' }
    assert.equal(wound,false,'no windup through a building')
    assert.equal(sim.hurtTotal,0,'no hurt through a building')
    c.clear()
  }
  // Same gunner, clear lane beside the building: the shot lands
  // for its table damage (balance untouched).
  {
    const sim=makeSim(()=>0,geo()); const {motor,c,step}=sim
    c.spawnNow({x:10,y:Y,z:12},'robbery')
    const e=isolate(c,'gunner')
    e.x=10; e.z=12; e.y=Y; e.yaw=Math.PI; e.cooldown=0
    motor.position.set(10,Y,0)
    step({},180)
    assert.equal(sim.hurtTotal,ENEMY_ATTACKS.shot.dmg,
      'clear lane shot lands: '+sim.hurtTotal)
    c.clear()
  }
  // Windup already running when cover intervenes: the strike
  // resolves into the wall, not the player.
  {
    const sim=makeSim(()=>0,geo()); const {motor,c,step}=sim
    c.spawnNow({x:0,y:Y,z:12},'robbery')
    const e=isolate(c,'gunner')
    e.x=0; e.z=12; e.y=Y; e.yaw=Math.PI
    e.state='windup'; e.attackName='shot'; e.windup=.05; e.windupTotal=.82
    motor.position.set(0,Y,0)
    step({},12)
    assert.equal(sim.hurtTotal,0,'cover taken during the tell breaks it')
    c.clear()
  }
})

test('sim: getup turns to the player, offscreen tell sustains', () => {
  const {motor,c,step}=makeSim()
  c.spawnNow({x:0,y:-19.05,z:3},'mugging')
  const e=isolate(c,'brawler')
  e.x=0; e.z=2; e.y=-19.05; e.yaw=0 // facing away from the player
  e.state='getup'; e.stagger=.55; e.cooldown=0
  step({},36)
  assert.equal(e.state,'chase','back on its feet')
  const diff=Math.abs(Math.atan2(Math.sin(e.yaw-Math.PI),
    Math.cos(e.yaw-Math.PI)))
  assert.ok(diff<.7,'rose turning toward the player: diff '+diff)
  assert.ok(e.cooldown>.3,'re-engage beat intact: '+e.cooldown)
  c.clear()
  // Behind-aim windup sustains the vignette; in-view does not.
  for (const [z,warns] of [[-2,true],[2,false]]) {
    const sim=makeSim()
    sim.c.spawnNow({x:0,y:-19.05,z:3},'mugging')
    const w=isolate(sim.c,'brawler')
    w.x=0; w.z=z; w.y=-19.05; w.yaw=z>0?Math.PI:0
    w.state='windup'; w.attackName='jab'; w.windup=.4; w.windupTotal=.46
    sim.motor.yaw=0
    sim.step({},6)
    assert.equal(sim.c.senseFlash>.4,warns,
      'windup at z='+z+' sense '+sim.c.senseFlash)
    sim.c.clear()
  }
  void motor
})

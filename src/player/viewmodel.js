import * as T from 'three'
// Camera-space first-person arms/feet. The real body is never drawn in
// first person (layers.js discards it whole); this rig is posed from
// clamped local targets, so no animation state -- swing, flip, wall
// crawl, combat, fall -- can swing a limb through the eye or stretch
// it across the frame. Targets stay 0.38-0.80m from the eye.
//
// The hands are the point: the web hand reaches toward the anchor the
// line is drawn to (camera.js passes its direction in camera space)
// with fingers curled round the line, the free hand counter-swings,
// combat strikes with the same wind/strike envelope that poses the
// body, and a flip tucks both hands in while the world goes round
// them. Poses are damped, never snapped, so a hand swap crosses the
// frame instead of teleporting.
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
const KICKS=new Set(['roundhouse','airKick','flyingKick','diveKick','sweep',
  'wallKick','ceilingDrop','meteor'])
const BOTH_FORWARD=new Set(['webShot','webStrike','impactWeb','tripWeb','webYank'])
const OVERHEAD=new Set(['groundPound','propThrow','enemyThrow','launcher','finisher'])
export function viewmodelPose(s={}){
  const t=s.time??0,mode=s.mode??'ground',move=s.move,planar=s.planar??0
  const run=clamp(planar/9,0,1),sway=Math.sin(t*(2+planar*.9))
  // grip: 0 fingers spread (web pose), 1 fist round a line or a strike.
  let L={x:-.30,y:-.34,z:-.55,rx:.5,rz:.25,grip:.25}
  let R={x:.30,y:-.34,z:-.55,rx:.5,rz:-.25,grip:.25}
  let feet=(s.pitch??0)>.85&&(s.grounded||s.wall)?1:0
  let footL=0,footR=0 // kick extension 0..1, per foot
  const cb=s.combat?.name?s.combat:null
  const turn=s.turn?.amount>0?s.turn:null
  if(cb){
    const side=cb.side>=0?1:-1,wind=clamp(cb.wind??0,0,1),strike=clamp(cb.strike??0,0,1)
    const lead=side>0?R:L,guard=side>0?L:R
    if(cb.name==='heal'){
      L={x:-.13,y:-.30,z:-.46,rx:.9,rz:.5,grip:.35}
      R={x:.13,y:-.30,z:-.46,rx:.9,rz:-.5,grip:.35}
    }else if(BOTH_FORWARD.has(cb.name)){
      // Both wrists up, fingers spread in the web pose, thrusting
      // through the strike so the shot leaves from the hands seen.
      const thrust=.12*wind+.3*strike
      L={x:-.17,y:-.10+.1*strike,z:-.52-thrust,rx:-.35,rz:.3,grip:0}
      R={x:.17,y:-.10+.1*strike,z:-.52-thrust,rx:-.35,rz:-.3,grip:0}
    }else if(OVERHEAD.has(cb.name)){
      const up=wind,st=strike
      L={x:-.24,y:-.2+.52*up-.34*st,z:-.55-.18*st,rx:-.4-1.1*up+.9*st,rz:.3,grip:.85}
      R={x:.24,y:-.2+.52*up-.34*st,z:-.55-.18*st,rx:-.4-1.1*up+.9*st,rz:-.3,grip:.85}
      feet=1
    }else if(KICKS.has(cb.name)){
      // The boot does the talking: one foot drives to centre frame,
      // hands counter-swing wide for balance.
      footR=strike;feet=1
      L={x:-.40,y:-.16+.14*strike,z:-.52,rx:.3,rz:.8,grip:.7}
      R={x:.40,y:-.24+.1*wind,z:-.50,rx:.5,rz:-.8,grip:.7}
    }else if(cb.name==='counter'||cb.name==='airSpin'){
      // Spinning strike: the lead arm sweeps across the frame.
      const sweep=-side*(wind*1.4-strike*1.7)
      lead.x=clamp(side*.3+sweep*.22,-.44,.44)
      lead.y=-.14+.12*strike;lead.z=-.58-.16*strike
      lead.rx=-.2;lead.rz=-side*.9+side*strike*1.2;lead.grip=.95
      guard.x=-side*.3;guard.y=-.2;guard.z=-.5;guard.rx=.4;guard.rz=side*.5;guard.grip=.8
    }else{
      // Punches and the rest: coil the striking hand back and out in
      // the windup, drive it to centre frame through the strike;
      // the guard hand stays up by the cheek the whole time.
      lead.x=side*(.3+.1*wind-.24*strike)
      lead.y=-.3+.08*wind+.2*strike
      lead.z=-.52+.07*wind-.28*strike
      lead.rx=.6-.9*strike;lead.rz=-side*(.25+.3*wind-.15*strike)
      lead.grip=.35+.65*Math.max(wind,strike)
      guard.x=-side*.23;guard.y=-.17+.05*strike;guard.z=-.47
      guard.rx=.75;guard.rz=side*.45;guard.grip=.85
    }
  }else if(mode==='swing'||move==='zip'||move==='point'){
    const side=(s.hand??1)>=0?1:-1
    const dir=s.anchorDir
    // The web hand reaches for the anchor itself, clamped into the
    // frame: up and toward the line's side, fingers curled round it.
    // Without a direction (a dash) it holds the old raised pose.
    const reach=dir?{
      x:clamp(dir.x*.62,-.42,.42),y:clamp(dir.y*.62,-.05,.38),
      z:clamp(-.55+dir.z*.18,-.72,-.44),
      rx:clamp(-Math.atan2(dir.y,Math.max(.25,-dir.z))-.25,-1.35,.2),
      rz:clamp(-Math.atan2(dir.x,Math.max(.3,dir.y+.45)),-.9,.9),grip:1}
      :{x:.18*side,y:.26,z:-.62,rx:-.95,rz:-.2*side,grip:1}
    // The free hand counter-swings against the arc, trailing lower
    // the faster and harder-loaded the swing.
    const load=clamp(s.tension??0,0,1),pace=clamp((s.speed??0)/45,0,1)
    const trail=Math.sin(t*2.6+side*1.7)*(.05+.09*pace)
    const free={x:-.34*side+trail*side,y:-.3-.06*load+trail,z:-.52+.06*pace,
      rx:.7,rz:.4*side,grip:.3}
    if(side>0){R=reach;L=free}else{L=reach;R=free}
    feet=(s.pitch??0)>1.05?1:0
  }else if(turn){
    // Going round with the body: a flip tucks both hands in to the
    // shins, a barrel throws them wide, a twist crosses them. The
    // group rides the camera, so the hands stay readable while the
    // city rotates behind them.
    const a=clamp(turn.amount,0,1)
    if(turn.kind==='barrel'){
      L={x:-.44,y:-.02,z:-.56,rx:.1,rz:1,grip:.6}
      R={x:.44,y:-.02,z:-.56,rx:.1,rz:-1,grip:.6}
    }else if(turn.kind==='twist'){
      L={x:.16*a-.3*(1-a),y:-.24,z:-.5,rx:.5,rz:-.6,grip:.7}
      R={x:-.16*a+.3*(1-a),y:-.3,z:-.52,rx:.5,rz:.6,grip:.7}
    }else{
      L={x:-.19,y:-.3,z:-.46,rx:.95,rz:.35,grip:.85}
      R={x:.19,y:-.3,z:-.46,rx:.95,rz:-.35,grip:.85}
      feet=1
    }
  }else if(mode==='ground'||mode==='land'){
    const p=sway*run;L.y+=p*.07;L.z+=p*.08;R.y-=p*.07;R.z-=p*.08
    L.grip=R.grip=.3+.4*run
    if(planar<.5){L.y+=Math.sin(t*1.6)*.008;R.y+=Math.cos(t*1.6)*.008}
  }else if(s.wall||move==='wallrun'||mode==='climb'){
    const p=Math.sin(t*5.2)
    L={x:-.26,y:-.02+p*.16,z:-.58,rx:-.4,rz:.15,grip:.9}
    R={x:.26,y:-.02-p*.16,z:-.58,rx:-.4,rz:-.15,grip:.9}
  }else if(mode==='swim'){
    const p=Math.sin(t*3.4)
    L={x:-.34,y:-.05+p*.18,z:-.60,rx:-.6+p*.5,rz:.5,grip:.2}
    R={x:.34,y:-.05-p*.18,z:-.60,rx:-.6-p*.5,rz:-.5,grip:.2}
  }else{ // air / fall: spread, bounded at frame edges, reaching
    const fall=clamp(-(s.vy??0)/40,0,1)
    L={x:-.42,y:-.1+.12*fall,z:-.58,rx:.2-.4*fall,rz:.75,grip:.15}
    R={x:.42,y:-.1+.12*fall,z:-.58,rx:.2-.4*fall,rz:-.75,grip:.15}
    feet=(s.pitch??0)>1.05?1:0
  }
  for(const a of [L,R]){
    a.x=clamp(a.x,-.45,.45);a.y=clamp(a.y,-.48,.38);a.z=clamp(a.z,-.8,-.38)
    a.grip=clamp(a.grip??0,0,1)
  }
  return {L,R,feet,footL,footR}
}
function capsule(r,len,mat){
  const m=new T.Mesh(new T.CapsuleGeometry(r,len,6,14),mat)
  m.frustumCulled=false;return m
}
export function createViewmodel(){
  const group=new T.Group();group.name='fp-viewmodel';group.visible=false
  const sleeve=new T.MeshStandardMaterial({color:0x14141a,roughness:.72})
  const glove=new T.MeshStandardMaterial({color:0x14141a,roughness:.6})
  const accent=new T.MeshStandardMaterial({color:0xd90429,roughness:.55,
    emissive:0xd90429,emissiveIntensity:.18})
  const legMat=new T.MeshStandardMaterial({color:0x101016,roughness:.8})
  const shoeMat=new T.MeshStandardMaterial({color:0xd90429,roughness:.6})
  const arms=[],hands=[]
  for(const side of [-1,1]){
    const arm=new T.Group()
    const fore=capsule(.048,.3,sleeve);fore.position.set(0,-.12,.12);fore.rotation.x=1.05
    const cuff=new T.Mesh(new T.TorusGeometry(.052,.014,8,20),accent)
    cuff.position.set(0,-.015,.015);cuff.rotation.x=.5;cuff.frustumCulled=false
    // The web-shooter on the wrist's underside, nozzle toward the
    // fingers: the line leaves from here, and it reads at a glance.
    const shooter=new T.Mesh(new T.BoxGeometry(.045,.028,.07),accent)
    shooter.position.set(0,-.045,-.01);shooter.rotation.x=.35;shooter.frustumCulled=false
    const hand=new T.Group()
    const palm=new T.Mesh(new T.SphereGeometry(.06,16,12),glove)
    palm.scale.set(.85,1.18,.55);palm.frustumCulled=false;hand.add(palm)
    const fingers=[]
    for(let i=0;i<4;i++){
      const f=capsule(.013,.052,glove)
      f.position.set(-.038+i*.025,.085,-.01);hand.add(f);fingers.push(f)
    }
    const thumb=capsule(.014,.046,glove)
    thumb.position.set(-side*.062,.01,-.01);thumb.rotation.z=side*.8;hand.add(thumb)
    arm.add(fore,cuff,shooter,hand);group.add(arm);arms.push(arm)
    hands.push({fingers,thumb,side})
  }
  const feet=[]
  for(const side of [-1,1]){
    const foot=new T.Group()
    const shin=capsule(.055,.30,legMat);shin.position.set(0,.16,.10);shin.rotation.x=.55
    const shoe=new T.Mesh(new T.BoxGeometry(.09,.055,.24),shoeMat)
    shoe.position.set(0,-.02,-.03);shoe.frustumCulled=false
    foot.add(shin,shoe);foot.position.set(side*.17,-.52,-.62);group.add(foot);feet.push(foot)
  }
  group.traverse(o=>{o.frustumCulled=false;if(o.isMesh)o.renderOrder=40})
  // Damped pose state: targets are poses, the hands travel to them.
  const cur=[{x:-.3,y:-.34,z:-.55,rx:.5,rz:.25,grip:.25},
             {x:.3,y:-.34,z:-.55,rx:.5,rz:-.25,grip:.25}]
  const footCur=[0,0]
  let shown=0,lagging=false
  const lagQ=new T.Quaternion()
  return {
    group,
    wear(set){
      if(!set)return
      sleeve.color.set(set.suit?.arms??set.jacket)
      glove.color.set(set.suit?.gloves??set.jacket)
      accent.color.set(set.suit?.web??set.lining)
      accent.emissive.set(set.suit?.web??set.lining)
      legMat.color.set(set.trousers);shoeMat.color.set(set.shoes)
      const gloss=set.suit?.material==='gloss'||set.suit?.material==='metal'
      sleeve.roughness=glove.roughness=gloss?.28:.68
    },
    update(camera,sample={},blend=0){
      shown=blend
      group.visible=blend>.55
      if(!group.visible){lagging=false;return}
      if(!group.parent&&camera.parent)camera.parent.add(group)
      group.position.copy(camera.position)
      // Through a body turn the hands lag the camera a few degrees,
      // the way arms trail a flip; otherwise they ride it exactly.
      const turning=(sample.turn?.amount??0)>0
      if(turning){
        if(!lagging){lagQ.copy(camera.quaternion);lagging=true}
        const k=1-Math.exp(-(sample.dt||1/60)*13)
        lagQ.slerp(camera.quaternion,k)
        group.quaternion.copy(lagQ)
      }else{lagging=false;group.quaternion.copy(camera.quaternion)}
      const pose=viewmodelPose(sample)
      const dt=clamp(sample.dt||1/60,0,.05)
      // The striking/reaching hand is quicker than the guard/free one.
      const rate=sample.combat?.name||sample.mode==='swing'?20:11
      const k=1-Math.exp(-dt*rate)
      ;[pose.L,pose.R].forEach((p,i)=>{
        const c=cur[i]
        for(const key of ['x','y','z','rx','rz','grip'])c[key]+=(p[key]-c[key])*k
        arms[i].position.set(c.x,c.y,c.z);arms[i].rotation.set(c.rx,0,c.rz)
        // Fingers: spread flat for the web pose, curled round a line
        // or into a fist, thumb across.
        const curl=-.45+c.grip*1.55,spread=(1-c.grip)*.16
        hands[i].fingers.forEach((f,j)=>{
          f.rotation.x=curl
          f.rotation.z=(j-1.5)*spread
          f.position.y=.085-c.grip*.028
        })
        hands[i].thumb.rotation.x=-.2+c.grip*.9
      })
      const kick=[pose.footL,pose.footR]
      feet.forEach((f,i)=>{
        footCur[i]+=(kick[i]-footCur[i])*(1-Math.exp(-dt*18))
        f.visible=!!pose.feet||footCur[i]>.03
        const e=footCur[i],side=i?1:-1
        f.position.set(side*(.17-.1*e),-.52+.3*e,-.62-.18*e)
        f.rotation.x=-.5*e
      })
    },
    hide(){group.visible=false;lagging=false},
    get visible(){return group.visible},
    // For tests and the dev stats: where the hands actually are.
    get hands(){return cur.map(c=>({...c}))}
  }
}

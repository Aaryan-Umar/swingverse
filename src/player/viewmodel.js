import * as T from 'three'
// Camera-space first-person arms/feet. The real body is never drawn in
// first person (layers.js discards it whole); this rig is posed from
// clamped local targets, so no animation state -- swing, flip, wall
// crawl, combat, fall -- can swing a limb through the eye or stretch
// it across the frame. Targets stay 0.38-0.78m from the eye.
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
export function viewmodelPose(s={}){
  const t=s.time??0,mode=s.mode??'ground',move=s.move,planar=s.planar??0
  const run=clamp(planar/9,0,1),sway=Math.sin(t*(2+planar*.9))
  let L={x:-.30,y:-.34,z:-.55,rx:.5,rz:.25},R={x:.30,y:-.34,z:-.55,rx:.5,rz:-.25}
  if(mode==='ground'||mode==='land'){
    const p=sway*run;L.y+=p*.07;L.z+=p*.08;R.y-=p*.07;R.z-=p*.08
    if(planar<.5){L.y+=Math.sin(t*1.6)*.008;R.y+=Math.cos(t*1.6)*.008}
  }else if(mode==='swing'||move==='zip'||move==='point'){
    const side=(s.hand??1)>=0?1:-1
    const up={x:.16*side,y:.24,z:-.62,rx:-.9,rz:-.2*side}
    const down={x:-.34*side,y:-.30,z:-.52,rx:.7,rz:.35*side}
    if(side>0){R=up;L=down}else{L=up;R=down}
  }else if(s.wall||move==='wallrun'||mode==='climb'){
    const p=Math.sin(t*5.2)
    L={x:-.26,y:-.02+p*.16,z:-.58,rx:-.4,rz:.15}
    R={x:.26,y:-.02-p*.16,z:-.58,rx:-.4,rz:-.15}
  }else if(mode==='swim'){
    const p=Math.sin(t*3.4)
    L={x:-.34,y:-.05+p*.18,z:-.60,rx:-.6+p*.5,rz:.5}
    R={x:.34,y:-.05-p*.18,z:-.60,rx:-.6-p*.5,rz:-.5}
  }else if(s.combat){
    const p=Math.sin(t*11),strike=Math.max(0,p)
    R={x:.14,y:-.16,z:-.55-strike*.22,rx:.2-strike*.5,rz:-.1}
    L={x:-.28,y:-.26,z:-.50,rx:.6,rz:.3}
  }else{ // air / fall / flip: spread, bounded at frame edges
    L={x:-.42,y:-.10,z:-.58,rx:.2,rz:.75}
    R={x:.42,y:-.10,z:-.58,rx:.2,rz:-.75}
  }
  for(const a of [L,R]){a.x=clamp(a.x,-.45,.45);a.y=clamp(a.y,-.48,.38);a.z=clamp(a.z,-.78,-.38)}
  const feet=(s.pitch??0)>.85&&(s.grounded||s.wall)?1:0
  return {L,R,feet}
}
function capsule(r,len,mat){
  const m=new T.Mesh(new T.CapsuleGeometry(r,len,6,14),mat)
  m.frustumCulled=false;return m
}
export function createViewmodel(){
  const group=new T.Group();group.name='fp-viewmodel';group.visible=false
  const sleeve=new T.MeshStandardMaterial({color:0x14141a,roughness:.72})
  const glove=new T.MeshStandardMaterial({color:0x14141a,roughness:.6})
  const accent=new T.MeshStandardMaterial({color:0xd90429,roughness:.55})
  const legMat=new T.MeshStandardMaterial({color:0x101016,roughness:.8})
  const shoeMat=new T.MeshStandardMaterial({color:0xd90429,roughness:.6})
  const arms=[]
  for(const side of [-1,1]){
    const arm=new T.Group()
    const fore=capsule(.042,.24,sleeve);fore.position.set(0,-.10,.10);fore.rotation.x=1.05
    const cuff=new T.Mesh(new T.TorusGeometry(.045,.012,8,20),accent)
    cuff.position.set(0,-.015,.015);cuff.rotation.x=.5;cuff.frustumCulled=false
    const hand=new T.Group()
    const palm=new T.Mesh(new T.SphereGeometry(.052,16,12),glove)
    palm.scale.set(.85,1.15,.55);palm.frustumCulled=false;hand.add(palm)
    for(let i=0;i<4;i++){
      const f=capsule(.011,.045,glove)
      f.position.set(-.033+i*.022,.075,-.01);f.rotation.x=-.35;hand.add(f)
    }
    const thumb=capsule(.012,.04,glove)
    thumb.position.set(-side*.055,.01,-.01);thumb.rotation.z=side*.8;hand.add(thumb)
    arm.add(fore,cuff,hand);group.add(arm);arms.push(arm)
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
  let shown=0
  return {
    group,
    wear(set){
      if(!set)return
      sleeve.color.set(set.suit?.arms??set.jacket)
      glove.color.set(set.suit?.gloves??set.jacket)
      accent.color.set(set.suit?.web??set.lining)
      legMat.color.set(set.trousers);shoeMat.color.set(set.shoes)
      const gloss=set.suit?.material==='gloss'||set.suit?.material==='metal'
      sleeve.roughness=glove.roughness=gloss?.28:.68
    },
    update(camera,sample={},blend=0){
      shown=blend
      group.visible=blend>.55
      if(!group.visible)return
      if(!group.parent&&camera.parent)camera.parent.add(group)
      group.position.copy(camera.position);group.quaternion.copy(camera.quaternion)
      const pose=viewmodelPose(sample)
      ;[pose.L,pose.R].forEach((p,i)=>{
        arms[i].position.set(p.x,p.y,p.z);arms[i].rotation.set(p.rx,0,p.rz)
      })
      for(const f of feet)f.visible=!!pose.feet
    },
    hide(){group.visible=false},
    get visible(){return group.visible}
  }
}

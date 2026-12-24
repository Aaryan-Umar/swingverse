import { Vector3, MathUtils } from 'three'

const {PI, sin, cos, min, max, exp, floor} = Math
const V=()=>new Vector3()
const ramp=(a,b,x)=>MathUtils.smoothstep(x,a,b)
const black=[.11,.05,.19], blue=[.25,1.04,1.27], yellow=[1.58,.81,.43], white=[1.45,1.52,1.42]
const gold=[1.23,.58,.43], lilac=[.89,.84,1.14], sky=[.41,.78,1.17]
const palette=[white,black,blue,black,yellow,white,black]
// A posed extremity can come back non-finite for a frame (a solver
// dividing by a degenerate length). Such a point must never enter a
// trail ring: one NaN makes the stride NaN, the trail length NaN and
// the ring index NaN, and copy(undefined) then throws every frame.
const finiteAt = at => !!at && Number.isFinite(at.x) &&
  Number.isFinite(at.y) && Number.isFinite(at.z)

export function createMarks(nib) {
  const flecks=Array.from({length:28},()=>({p:V(),v:V(),dir:V(),age:0,life:0}))
  let next=0,last='',beat=0
  const point=V(),axis=V(),cross=V(),normal=V(),lift=V()

  function flick(at,to,velocity,event) {
    if(!finiteAt(at) || !finiteAt(to) || !finiteAt(velocity)) return
    const stop=event==='catch', step=event==='land', opening=event==='cast'
    axis.subVectors(to,at).normalize()
    normal.set(0,1,0)
    if(Math.abs(axis.y)>.8) normal.set(1,0,0)
    cross.crossVectors(axis,normal).normalize()
    normal.crossVectors(cross,axis)
    const count=stop?5:step?7:opening?4:3
    const size=stop?4.8:step?1.26:1
    for(let i=0;i<count;i++) {
      const f=flecks[next]
      next=(next+1)%flecks.length
      const scalar=.5+.5*cos(beat+7.13*i)
      const a=i*2.31+scalar+beat
      f.p.copy(at)
      f.dir.copy(axis).multiplyScalar(step?.17+scalar*.39:stop?.54:.97)
        .addScaledVector(cross,cos(a)).addScaledVector(normal,sin(a)).normalize()
      f.v.copy(f.dir).multiplyScalar((1.8+2.74*scalar)*size)
      if(!stop && !step) f.v.addScaledVector(velocity,.72)
      f.age=0
      f.life=(.10+scalar*.079)*(step?1.21:1)
      f.pigment=palette[i]
      f.width=(.008+.006*scalar)*size
      f.length=(i===0?.22:i===2?.145:.036+.036*scalar)*size
    }
    beat+=2.4
  }

  function fleck(f,dt) {
    const u=f.age/f.life
    const shape=(1-u*u)*(.67+.33*sin(PI*u))
    const length=f.length*shape
    nib.begin()
    point.copy(f.p).addScaledVector(f.dir,-.72*length)
    nib.point(point,0,f.pigment,0)
    point.copy(f.p).addScaledVector(f.dir,.07*length)
    nib.point(point,f.width*shape,f.pigment,.95,.48*shape)
    point.copy(f.p).addScaledVector(f.dir,.28*length)
    nib.point(point,0,f.pigment,0)
    nib.end()
    f.p.addScaledVector(f.v,dt)
    f.v.y-=8*dt
    f.age+=dt
  }

  // Keep the last few true poses, including the turn of a wrist or heel.
  // A gesture starts at that extremity and is left behind in world space.
  const gestures=Array.from({length:4},()=>({
    pos:Array.from({length:7},V),weight:0
  }))
  let frames=0,slot=0
  function gesture(i,t,dt,at,energy) {
    const trail=gestures[i]
    const heel=i>=2
    if(!finiteAt(at)) { trail.weight=0; return }
    trail.pos[slot].copy(at)
    const peak=.5+.5*sin(t*6.14+i*1.59+sin(t*2.63))
    const drive=Number.isFinite(energy) ? energy : 0
    const gain=Number.isFinite(dt) ? 1-exp(-28*dt) : 0
    if(!Number.isFinite(trail.weight)) trail.weight=0
    trail.weight+=(drive*ramp(.47,.98,Number.isFinite(peak)?peak:.5)-trail.weight)*gain
    if(!(trail.weight>=.03) || frames<3) return
    // A hard catch can travel nearly two metres in one drawing. End the
    // streak before it reaches the camera as it follows the turning heel.
    const stride=at.distanceTo(trail.pos[(slot+6)%7])
    if(!Number.isFinite(stride)) { trail.weight=0; return }
    const n=min(frames-1,(heel?2.3:1.9)*(.67+.59*trail.weight),1.57/(.001+stride))
    if(!Number.isFinite(n) || n<=0) return
    const color=heel?gold:sky
    nib.begin()
    for(let j=0;j<=8;j++) {
      const h=j/8, age=n*h, k=min(6,max(0,floor(age)))
      const prev=((slot+7-k)%7+7)%7
      const p=point.copy(trail.pos[prev]).lerp(trail.pos[(prev+6)%7],age-k)
      const tint=j<3?color:lilac
      const weight=sin(h*PI)**.64*(1.55-h)*(1-ramp(1.3,1.98,at.distanceTo(p)))
      nib.point(p,.0081*weight,tint,(heel?.55:.43)*weight*trail.weight,.41*weight,-1)
    }
    nib.end()
  }

  function reset() {
    next=frames=slot=beat=0
    last=''
    for(const f of flecks) f.life=0
    for(const g of gestures) g.weight=0
  }
  // `hand` is the one on a line, which leaves no streak of its own.
  function step(t,dt,motor,player,hand=motor.action.hand) {
    const {mode,impact,velocity}=motor.action
    if(finiteAt(player.eyes)) nib.face.copy(player.eyes)
    else if(finiteAt(motor.position)) nib.face.copy(motor.position).y+=1.51
    if(last!==mode && mode==='land' && impact>8) {
      const feet=player.feet
      const foot=feet && finiteAt(feet[0]) && finiteAt(feet[1])
        ? (feet[0].y<feet[1].y ? feet[0] : feet[1]) : null
      point.copy(foot || motor.position)
      point.y=motor.position.y+.038
      const to=lift.copy(point)
      to.y+=1
      flick(point,to,velocity,'land')
    }
    last=mode
    const flying=mode==='air' || mode==='swing' || mode==='jump'
    const speed=finiteAt(velocity)?velocity.length():0
    const energy=flying?ramp(15,34,speed):0
    frames=min(frames+1,7)
    slot=(slot+1)%7
    for(let i=0;i<2;i++) {
      gesture(i,t,dt,player.wrists?.[i],hand===(i?-1:1)?0:energy)
      if(player.feet) gesture(i+2,t,dt,player.feet[i],energy)
    }
    for(const f of flecks) if(f.age<f.life) fleck(f,dt)
  }
  return {step,flick,reset}
}

import { Vector3, MathUtils } from 'three'
import { createNib } from './fiber/nib.js'
import { createMarks } from './fiber/marks.js'
import { plain } from './fiber/webs.js'

const {PI, sin, cos, abs, min, max, exp} = Math
const V=()=>new Vector3()
const ramp=(a,b,x)=>MathUtils.smoothstep(x,a,b)
const bell=x=>max(0,1-x*x)**2
const flight=.10, recoil=.18
const sea=[.33,1.12,1.29], pearl=[1.22,1.18,1.05]

// Each cuff has an independent spool, so one can be winding in while the
// other is thrown. Work in the plane normal to the wrist-to-anchor chord.
export function spool(nib,marks,side,dye) {
  const tip=V(), hand=V(), tangent=V(), aside=V(), up=V()
  const speed=V(), change=V(), pull=V(), point=V(), drop=V()
  const ink=[0,0,0], hair=[0,0,0]
  const modes=[{p:V(),v:V()},{p:V(),v:V()}]
  let active=false, reach=0, age=0, free=0, tension=0, seed=0, travel=0, sag=0, held=null

  function reset(){ active=false; reach=0; sag=0; held=null }

  // The line as it hangs once caught, with no cast and no marks: for a
  // line that is first drawn when it has long been held.
  function hold(t,wrist,target,action,yaw) {
    active=true; age=flight+1; free=0; travel=1; reach=1
    held=target
    tip.copy(target)
    hand.copy(wrist)
    seed=side*1.73+t*7.1
    speed.copy(action.velocity)
    tension=action.tension
    aside.set(side*cos(yaw),0,-side*sin(yaw))
    for(const {p,v} of modes) { p.setScalar(0); v.setScalar(0) }
  }

  // The first two transverse harmonics respond to impulses at the moving
  // end. The high, taut notes settle quickly. No iterative length solve.
  function bend(dt,wind,length) {
    const frequency=22+20*tension
    const drag=.041*(1-.88*tension)
    pull.set(1.4*wind,-9,.49*wind).addScaledVector(speed,-drag*frequency)
    pull.addScaledVector(tangent,-pull.dot(tangent))
    change.addScaledVector(tangent,-change.dot(tangent)).clampLength(0,12)
    for(let i=0;i<2;i++) {
      const {p,v}=modes[i], n=i+1
      const rate=frequency*n
      v.addScaledVector(change,-2/(PI*n))
      const h=dt*.5
      for(let j=0;j<2;j++) {
        if(!i) v.addScaledVector(pull,h*4/PI)
        v.addScaledVector(p,-rate*rate*h).multiplyScalar(exp(-rate*.62*h))
        p.addScaledVector(v,h)
      }
      p.addScaledVector(tangent,-p.dot(tangent)).clampLength(0,min(length*.046,.22)/n)
      v.addScaledVector(tangent,-v.dot(tangent))
    }
  }

  // `glow` runs from 0 to 1 while the run is at its peak: the line is
  // painted brighter and a little bolder. `fine` is the share of the
  // samples drawn: all of them for the player's own line, fewer for a line
  // seen from farther off.
  function step(t,dt,wrist,target,action,yaw,u,glow=0,fine=1) {
    // A moving anchor (helicopter ring) is the same target object
    // travelling: follow it every frame, never recast. The old
    // distance check drew the tip static until it had moved 1 cm,
    // then recast (age/reach reset) every frame at cruise speed.
    const cast=target && (!active || (target!==held &&
      tip.distanceToSquared(target)>.0001))
    if(target && target===held && active) tip.copy(target)
    if(cast) {
      active=true; age=free=travel=0
      held=target
      tip.copy(target)
      hand.copy(wrist)
      seed=side*1.73+t*7.1
      speed.copy(action.velocity)
      tension=0
      sag=0
      aside.set(side*cos(yaw),0,-side*sin(yaw))
      for(const {p,v} of modes) { p.setScalar(0); v.setScalar(0) }
      marks.flick(wrist,tip,speed,'cast')
    } else if(!target && active) {
      active=false; held=null
      free=0
      marks.flick(wrist,tip,speed,'release')
    }
    if(!active && !reach) return

    const d=cast?0:dt
    change.copy(speed).negate()
    if(d>0) speed.subVectors(wrist,hand).multiplyScalar(1/d)
    change.add(speed)
    hand.copy(wrist)
    tangent.subVectors(tip,hand)
    const length=tangent.length()
    if(length<.08) return reset()
    tangent.multiplyScalar(1/length)
    // Parallel transport prevents the bristles flipping as the cord goes
    // over the vertical at the bottom of the arc.
    aside.addScaledVector(tangent,-aside.dot(tangent))
    if(aside.lengthSq()<.002) aside.set(0,1,0).cross(tangent).multiplyScalar(side)
    aside.normalize()
    up.crossVectors(tangent,aside).multiplyScalar(side)

    const was=age
    if(active) {
      age+=dt
      if(abs(age-flight)<1e-6) age=flight
      tension+=(action.tension-tension)*(1-exp(-29*dt))
      sag+=((action.slack||0)-sag)*(1-exp(-12*dt))
      const p=min(1,age/flight)
      reach=p*(.46+.54*p+.73*p*(1-p))
      if(was<flight && age>=flight) marks.flick(tip,hand,speed,'catch')
    } else {
      const from=free
      free=min(1,free+dt/recoil)
      reach*=((1-free*free)/(1-from*from))**2
      if(free>=1) return reset()
      tension*=exp(-21*dt)
    }
    travel+=dt
    bend(dt,u.wind.value,length)
    const span=reach*length
    const opacity=1-ramp(.68,.99,free)
    const castTime=age/flight
    const throwBend=min(3.7,.105*length)*reach*(1-ramp(.45,1.09,castTime))
    const curl=sin(PI*free)*min(3.5,.12*length)*(1-free*free)
    const load=max(0,age-flight)
    const snap=min(1,length/13)*ramp(0,.035,load)*exp(-load*14)
    const close=min(1,span/2.6)
    const wave=seed+travel*3.7
    const light=u.lit.value*(1-u.night.value)
    const tint=light*.12
    const off=1-tension
    // A line gone loose over the top of a swing hangs in a shallow curve:
    // the dip of an arc that much longer than the chord.
    const dip=min(.3*length,Math.sqrt(.375*length*sag))
    drop.set(0,-1,0).addScaledVector(tangent,tangent.y)
    function path(q) {
      const f=reach*q, angle=PI*q
      const loose=sin(angle)
      const arc=4*q*(1-q)*throwBend
      const twist=angle*(1.12+.81*free)-3.2*free
      const pulse=snap*bell((q-1+load*6)/.67)
      const flutter=.009*off*loose*close
      return point.copy(hand).addScaledVector(tangent,span*q)
        .addScaledVector(modes[0].p,sin(PI*f))
        .addScaledVector(modes[1].p,sin(2*PI*f))
        .addScaledVector(aside,.91*arc+curl*q*sin(twist)+.39*pulse*loose+flutter*sin(8*angle-wave))
        .addScaledVector(up,.35*arc+curl*q*.57*(.43+cos(twist))+flutter*cos(7*angle+wave))
        .addScaledVector(drop,4*q*(1-q)*dip)
    }

    // A pair of split hairs lift out of the binding. They part farthest
    // during the cast and settle into intermittent slivers of reflected sky.
    const k=dye.tint
    const H=max(8,Math.round(40*fine)), N=max(16,Math.round(104*fine))
    // Four translucent filaments spiral out of the wrist and
    // braid into the line (Nathan's TASM POV reference: web
    // fluid as multi-strand spiralling filaments at the wrist,
    // settling to a single cord). Two long, two short.
    for(let strand=0;strand<4;strand++) {
      const end=min(span,([3.3,1.41,2.2,1.05][strand])+2.2*off)
      const base=strand%2?pearl:sea
      hair[0]=base[0]*k[0]; hair[1]=base[1]*k[1]; hair[2]=base[2]*k[2]
      nib.begin()
      for(let i=0;i<=H;i++) {
        const s=i/H, distance=s*end
        const angle=sin(wave)*.32+distance*3.16+strand*PI/2+.32*side
        const taper=sin(PI*s)
        const tuft=(.025+.061*off)*(strand%2?.76:1)*close*taper*(1.42-s)
        const r=tuft*(.68+.32*cos(angle))
        path(distance/span).addScaledVector(up,r*sin(angle)).addScaledVector(aside,r*cos(angle))
        nib.point(point,.0023*taper,hair,
          opacity*taper*(.58+.24*sin(wave*.65+angle)),.31*taper)
      }
      nib.end()
    }
    // Spacing tightens at the hand. The gleam runs back down the filament
    // at the catch, then breaks into uneven, quieter planes of silver.
    const catchLight=(1-ramp(.08,.22,load))*ramp(.83,1,castTime)
    const glint=1-load/.15
    nib.begin()
    for(let i=0;i<=N;i++) {
      const s=i/N, q=s*(.19+.81*s), m=span*q
      const phase=m*1.34+.37*sin(.73*m)+wave*.42
      const facet=.5+.34*sin(phase)+.16*sin(phase*3+1.7)
      const accent=bell((facet-.92)/.16)
      const shine=accent*.36+catchLight*bell((q-glint)/.135)*.75+.52*bell((m-.24)/.16)
      const silver=.59+.29*facet
      ink[0]=(silver+tint+shine*.74+.46*glow)*k[0]
      ink[1]=(silver+.136+shine+.52*glow)*k[1]
      ink[2]=(1.038-tint*.29+shine*1.13+.6*glow)*k[2]
      const open=active && age>=flight ? 1 : 1-ramp(.90,1,q)
      const radius=(.0062+.0042*facet+.0026*shine)*(.45+.55*ramp(0,.18,m))*open*(1+.3*glow)
      path(q)
      nib.point(point,radius,ink,opacity*(.86+.14*facet),(.61+.19*facet)*open,.46*open,
        9.7*m+wave*.79+sin(phase))
    }
    nib.end()
  }
  return {step,reset,hold}
}

export function createFiber(ctx) {
  const nib=createNib(ctx)
  const marks=createMarks(nib)
  // The web's color, shared by both spools; changed only from the menu.
  const dye={tint:plain.tint}
  const reels=[spool(nib,marks,1,dye),spool(nib,marks,-1,dye)]
  // A dash in mid-air throws no web. The motor still marks where the burst
  // ends, but nothing is drawn to it and both hands stay free.
  let dash=null
  function reset() {
    for(const reel of reels) reel.reset()
    marks.reset()
    nib.flush()
    dash=null
  }
  function step(t,dt,motor,player,camera) {
    const {action}=motor
    if(t===0) reset()
    if(dt<=0) return
    if(action.move==='zip' && action.anchor) dash=action.anchor
    const bare=!!action.anchor && action.anchor===dash
    for(let i=0;i<2;i++) {
      const anchor=!bare && action.hand===(i?-1:1)?action.anchor:null
      reels[i].step(t,dt,player.wrists[i],anchor,action,motor.yaw??0,ctx.u,player.pace?.peak??0)
    }
    marks.step(t,dt,motor,player,bare ? 0 : action.hand)
    nib.flush()
  }
  return {step,reset,dye(color){dye.tint=(color||plain).tint}}
}

import { Vector3,Quaternion,MathUtils } from 'three'
import {clearance} from './clearance.js'
import {near,share,foot,patience,before,behind,facing as wallward,pace,quicken,
  side,tight,roomy,step,reach,toward,escape,hurry,steep,over} from './follow.js'
import {undergroundAt} from '../expansion/subway-zones.js'
import {expansionSettings} from '../expansion/settings.js'
import {createFirstPerson,eyeAt,wrapAngle,fpNear,coupleFpYaw,TP_NEAR,VIEWS} from './first-person.js'

const {clamp,smoothstep}=MathUtils,{sin,cos,abs,min,max,exp}=Math
const approach=(a,b,rate,dt)=>b+(a-b)*exp(-rate*dt)
const difference=(a,b)=>Math.atan2(sin(a-b),cos(a-b))
const rays=[[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]]
// How far the player can tip the view up and down, and how long a turn to
// the race's mark takes.
const lowest=-1.02,highest=1.275,faceTime=.3
// First person looks further both ways: up at the anchor, down at the
// the body's own legs and feet below.
const fpLowest=-1.45,fpHighest=1.38

// The yaw and pitch that put a point in the middle of the picture from an eye.
export function bearing(eye,point){
  const x=point.x-eye.x,y=point.y-eye.y,z=point.z-eye.z
  return {yaw:Math.atan2(-x,-z),pitch:Math.atan2(-y,Math.hypot(x,z))}
}

// The orbit is a physical boom with a shoulder offset. Intent is kept
// distinct from the rendered angle so a parapet doesn't steer a jump.
export function createLens(camera,motor,ctx={}){
  // The street is no solid of the city's, but the body stands on it wherever
  // there is no water (motion/body.js). The view's probes meet it as they
  // meet a roof: looking up from low, the boom draws in along the street and
  // never passes under it.
  const street=motor.street??(()=>-Infinity)
  function cast(a,b,r=.2,lens=true,seconds=0){
    const d=motor.cast(a,b,r,lens,seconds)
    if(b.y>=a.y)return d
    let level=street(b.x,b.z)
    if(level===-Infinity)level=street(a.x,a.z)
    // The centre of a probe stays its radius over the street, or, from a
    // start already lower, no lower than it starts.
    const low=min(a.y,level+r)
    if(b.y>=low)return d
    const t=(a.y-low)/(a.y-b.y)
    if(street(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t)===-Infinity)return d
    return min(d,t*a.distanceTo(b))
  }
  const clearancePass=clearance(camera,motor,cast)
  // The eye can travel a little beyond vertical to clear an overhang
  // without flipping the orbit or changing direction on the stick.
  const maxPitch=2.24
  const chest=new Vector3(),end=new Vector3(),boom=new Vector3()
  let zoom,yaw,pitch,yawRest,pitchRest,roll,flight,quick,lead,arm,tilt,wait,travel,slide
  // Seconds left of a turn to face the race's mark, or none.
  let facing=0
  // The camera assist: the speed of its turn, the seconds since a hand last
  // moved the view, and whether the body has yet to come round to where that
  // hand left it. `bound` is the way the player is going, across the ground.
  let turning=0,handRest=Infinity,aimed=false
  // Whether a wall has the view squeezed, and for how long, 0 to 1, with no
  // way out to turn to.
  let cramped=false,stuck=0
  const bound={x:0,z:0}
  // What the eye has still to draw of a look read all at once by a frame,
  // and the ticks it has left to draw it in (see look).
  let heldYaw=0,heldPitch=0,spread=1
  const projected=new Vector3(),feet=new Vector3(),shoulder=new Vector3()
  const tail=new Vector3(),goal=new Vector3(),stop=new Vector3(),track=new Vector3()
  const corner=new Vector3(),prior=new Vector3(),perp=new Vector3()
  const nudge=new Vector3(),focus=new Vector3(),tryEye=new Vector3(),bias=new Vector3()
  const up=new Vector3(),right=new Vector3(),centre=new Vector3()
  let shield,height,ground,shock,lastYaw,captured=false,panRate,tiltSpeed,reachSpeed,bankLimit
  let rush,plunge,curl,previousProbe,tip,following,override,reframe,stepHeight
  let sag,ease,grab,line,lineAge,heed,regard,slack,bend,duck,roof,roofed,span,below,aloft
  // First person (first-person.js): the mode, the blend from the boom to
  // the eyes, and its small motions. The settings are read live, so the
  // pause menu and Controls page change it under the player's feet.
  // Other code may read the state -- `ctx.firstPerson`, `lens.view`,
  // `lens.viewBlend`, `lens.eye` -- the lens is its only writer.
  const viewSettings=ctx.viewSettings??expansionSettings
  const fp=createFirstPerson(viewSettings)
  // The Eyes Open intro always plays third person, whatever view was
  // saved: while held, the effective view is the boom (real body
  // drawn, third-person field/near/alignment target) and the chosen
  // view waits here, still kept in the settings untouched, until
  // releaseHeldView() at the handoff to play. Null when not held.
  let heldView=null
  const eye=new Vector3(),eyeOffset=new Vector3(),eyeGoal=new Vector3(),boomPos=new Vector3()
  let eyeReady=false,lateralAccel=0,prevPitch=0,pitchRate=0
  const invQuat=new Quaternion()
  const prevVel=new Vector3()
  if(ctx&&typeof ctx==='object')ctx.firstPerson??=fp.state
  // `assist` is the player's choice to have the view follow by itself.
  const lens={look,reset,update,yaw:0,pitch:0,focus:5.24,flight:0,speed:0,assist:false,
    fp:fp.state,eye,
    get view(){return fp.mode},
    // The chosen view: while the intro holds the boom this is the
    // view waiting for the handoff, which is what the pause menu
    // and Controls switches show and flip.
    get chosenView(){return heldView??fp.mode},
    get firstPerson(){return fp.first},
    get viewBlend(){return fp.blend},
    setView(mode,options){return setView(mode,options)},
    holdThirdPerson(){return holdThirdPerson()},
    releaseHeldView(){return releaseHeldView()},
    // While held, toggling flips the view waiting for the handoff,
    // never the third-person picture on screen.
    toggleView(){return setView((heldView??fp.mode)==='first'?'third':'first')}}
  function setView(mode,{instant=false}={}){
    if(heldView!==null){
      // A choice made during the intro is kept for the handoff;
      // the picture stays third person until then.
      if(!VIEWS.includes(mode))return heldView
      heldView=mode
      if(viewSettings.view!==mode){
        if(typeof viewSettings.set==='function')viewSettings.set('view',mode)
        else viewSettings.view=mode
      }
      fp.setView('third',{instant:true})
      pitch=lens.pitch=clamp(pitch,lowest,highest)
      return heldView
    }
    const was=fp.mode
    fp.setView(mode,{instant})
    if(fp.mode===was&&!instant)return fp.mode
    // Keep the kept setting and the lens saying the same thing.
    if(viewSettings.view!==fp.mode){
      if(typeof viewSettings.set==='function')viewSettings.set('view',fp.mode)
      else viewSettings.view=fp.mode
    }
    // The boom's own habits start again from the player's exact view.
    tip=heed=regard=duck=facing=0
    if(!fp.first)pitch=lens.pitch=clamp(pitch,lowest,highest)
    return fp.mode
  }
  // Hold the boom for the Eyes Open intro: remember the saved/chosen
  // view, put the effective view on the boom at once, and recompute
  // the pose now so the body clip, field, near plane and
  // the camera the intro arcs onto are all third person's, exactly
  // as a saved-third-person load has them. The kept setting is not
  // written, so closing the page mid-intro loses nothing.
  function holdThirdPerson(){
    if(heldView!==null)return heldView
    heldView=VIEWS.includes(viewSettings.view)?viewSettings.view:fp.mode
    fp.setView('third',{instant:true})
    tip=heed=regard=duck=facing=0
    pitch=lens.pitch=clamp(pitch,lowest,highest)
    update(0,{})
    return heldView
  }
  // The intro is complete and play is handed over: step into the
  // waiting view with the usual blend from the boom (a waiting
  // third person simply stays). Called no earlier than that.
  function releaseHeldView(){
    if(heldView===null)return fp.mode
    const target=heldView
    heldView=null
    return setView(target)
  }

  function reset(state={}){
    yaw=lens.yaw=state.yaw??0
    pitch=lens.pitch=state.pitch??.08
    zoom=arm=state.zoom??5.24
    height=1.356
    ground=stepHeight=motor.position.y
    roll=flight=quick=tilt=wait=travel=slide=shock=0
    panRate=tiltSpeed=reachSpeed=0
    nudge.set(0,0,0)
    rush=plunge=curl=tip=reframe=0
    sag=ease=grab=lineAge=heed=regard=slack=bend=duck=roofed=roof=aloft=0
    below=false
    span=6
    line=null
    following=override=false
    captured=false
    facing=0
    turning=bound.x=bound.z=0
    handRest=Infinity
    aimed=cramped=false
    stuck=0
    heldYaw=heldPitch=0
    spread=1

    lastYaw=yaw
    shield=0
    // A respawn is no place for a transition: arrive in the chosen
    // view -- unless the intro is holding the boom, when the chosen
    // view still waits for the handoff and the respawn is third
    // person like the rest of the animation.
    if(heldView!==null&&VIEWS.includes(viewSettings.view))heldView=viewSettings.view
    fp.setView(heldView!==null?'third':viewSettings.view??fp.mode,{instant:true})
    eyeReady=false
    lateralAccel=0;prevVel.set(0,0,0)
    lead=.37
    yawRest=pitchRest=4
    update(0,{})
  }

  // `pointer` is the part of the look the pointer made since the frame
  // before, and `span` the ticks of the frame from this one on. A frame
  // reads the pointer once, on its first tick, and a slow frame runs
  // several ticks: the aim turns at once, but the eye draws the pointer's
  // turn over the frame's ticks, as it would at one tick a frame. Keys and
  // sticks turn the view a tick at a time already.
  function look({dx=0,dy=0,zoom:change=0,locked=false,span,pointer}={}){
    captured=locked
    // First person's own sensitivity, faded in with the blend.
    const sense=fp.sensitivity(fp.blend)
    if(sense!==1){dx*=sense;dy*=sense;if(pointer)pointer={dx:pointer.dx*sense,dy:pointer.dy*sense}}
    const low=fp.first?fpLowest:lowest,high=fp.first?fpHighest:highest
    // A hand on the view ends a turn to the mark, wherever it has got to.
    // It takes the view from the assist as well, at once and for a while.
    if(abs(dx)>.0001||abs(dy)>.0001){
      facing=0
      turning=handRest=0
      aimed=true
    }
    if(abs(dx)>.0001)yawRest=0
    if(abs(dy)>.0001){
      pitchRest=0
      // Pick up the exact view on the first vertical mouse movement.
      pitch+=tip+heed
      tip=heed=regard=0
      override=true
    }
    const from=pitch
    yaw+=dx
    // First-person head/body yaw coupling, applied as the look
    // lands -- before the motor steps and the actor animates --
    // so the body is already turned when the frame draws: on
    // the ground it turns with the camera past neck range, in
    // the air the look clamps off the body's facing. Turning
    // round can never face the hollow back of the own torso.
    if(fp.first&&!ctx.actor?.dancing){
      const a=motor.action
      const grounded=(a.mode==='ground'||a.mode==='land')&&!a.wall
      const coupled=coupleFpYaw(yaw,motor.yaw,{grounded})
      yaw=coupled.yaw;motor.yaw=coupled.bodyYaw
    }
    pitch=clamp(pitch+dy,low,high)
    if(pointer){
      heldYaw+=pointer.dx
      heldPitch+=clamp(from+pointer.dy,low,high)-from
    }
    if(span)spread=span
    // No zoom in first person (Nathan): wheel/pinch/pad zoom is
    // ignored whole while in (or stepping into) the eyes -- it
    // neither changes the kept field of view nor moves the boom
    // underneath. Field of view is a settings slider only.
    if(change&&!fp.first&&fp.blend<=.5)zoom=clamp(zoom+change,1.11,9.5)
    // The grapple immediately sees the player's aim.
    lens.yaw=yaw
    lens.pitch=pitch
  }

  // Turn the view, and nothing else, to put the race's mark in the middle of
  // the picture. Without a mark it does nothing.
  lens.face=()=>{
    facing=faceTime
  }

  // How much of its usual distance the view would have at this heading, a
  // moment from now, as the eye sits without a wall in its way.
  function room(heading,origin){
    const sight=clamp(pitch+tip+heed,-.3,steep)
    end.set(origin.x+sin(heading)*span*cos(sight),origin.y+sin(sight)*span,origin.z+cos(heading)*span*cos(sight))
    return cast(origin,end,.2)/span
  }
  // The turn that gives the view its room: the one wanted, held back where
  // it leads into a wall, or the way out of one.
  function roomFor(want,turn,free,quick,p){
    stop.copy(p);stop.y+=1.2
    track.copy(stop).addScaledVector(motor.velocity,.35)
    const far=stop.distanceTo(track),open=far>.01?cast(stop,track,.3,false):0
    if(open<far)track.lerp(stop,1-open/far)
    const here=min(room(yaw,stop),room(yaw,track))
    cramped=here<(cramped?roomy:tight)
    if(!cramped)return want?want*toward(room(yaw+Math.sign(want)*.3,track)):0
    // Toward behind her either way. Away from it only with no hand on the
    // stick, as the view would steer her.
    const way=Math.sign(turn)||1
    for(let d=step;d<=reach;d+=step)for(const to of free?[way,-way]:[way]){
      if(!free&&d>abs(turn)+step)return 0
      if(min(room(yaw+to*d,track),room(yaw+to*d,stop))>=roomy)return to*(quick?escape:foot[1])*smoothstep(d,0,.5)
    }
    return 0
  }

  // One tick of the assist. Like any look it moves the heading and nothing
  // else: the player is moved by the player.
  function trail(dt,input,aerial,p){
    const {velocity:v,action:a}=motor
    // On a tram or a car roof, the way she goes is the way she walks on it.
    const ride=aerial?null:a.support
    const x=v.x-(ride?.x??0),z=v.z-(ride?.z??0)
    // A line swings her from side to side as well as on: take the way she
    // goes over a moment, not from tick to tick.
    const settle=aerial?5:12
    bound.x=approach(bound.x,x,settle,dt)
    bound.z=approach(bound.z,z,settle,dt)
    const speed=Math.hypot(bound.x,bound.z)
    const stickX=input.x??0,stickY=input.y??0
    const steering=abs(stickX)>.08||abs(stickY)>.08
    const ahead=stickY>.5&&abs(stickX)<.45
    let turn=0,want=0
    if(a.wall&&!a.ascent){
      // Climbing: the wall in front, and otherwise a steady view. Only for
      // the stick held ahead, which a turn to the wall keeps on it: held
      // any other way, the turn would pull her off.
      if(ahead&&v.lengthSq()>.25){
        turn=difference(Math.atan2(a.wall.x,a.wall.z),yaw)
        want=wallward(turn)
      }
    }else if(!a.wall&&!a.ascent&&a.move!=='wallrun'&&speed>.01){
      turn=difference(Math.atan2(-bound.x,-bound.z),yaw)
      want=behind(turn,speed,aerial,abs(stickX))
      // She runs at the view, the stick asks her back toward it, or the
      // line swings her back: it stays. Only a free coast, with no hand on
      // anything, is followed from any side.
      if(steering||a.mode!=='air')want*=before(turn)
      if(steering)want*=before(Math.atan2(stickX,stickY))
    }
    // Pointed ahead, the stick or a held line takes her where the view looks.
    const led=ahead||!!input.grip&&!!(input.locked||input.aim)
    if(abs(turn)<near||!aerial||!led)aimed=false
    handRest+=dt*(aimed?patience:1)
    const steady=want,own=share(handRest)
    // She has only just been sent off to a side: the stick says so first.
    const aside=steering&&!a.wall&&!a.ascent?Math.atan2(-stickX,stickY):0
    const out=abs(aside)<=side&&abs(aside)>abs(turn)?aside:turn
    // On foot with the stick held the view is what steers her, so there the
    // way out is no quicker than any other turn.
    const quick=aerial||!steering
    want=roomFor(want,out,!steering,quick,p)
    // Held into a wall at the view's own back, any turn would take her off
    // it; and a hand on the view has it. Then it rises further over her after all.
    stuck=clamp(stuck+(cramped&&!(want&&own)?1:-1)*dt/.4,0,1)
    turning=pace(turning,want*own,dt,cramped&&quick&&abs(want)>abs(steady)?hurry:quicken)
    yaw+=turning*dt
  }

  // `mark` is where a race leads next, or nothing: a point to keep in view.
  function update(dt,input={},p=motor.position,mark){
    const {velocity:v,action:a}=motor
    // A view chosen elsewhere (the pause menu's switch) is taken up
    // here -- while the intro holds the boom it only changes the
    // view waiting for the handoff, never the picture.
    if(heldView!==null){
      if(VIEWS.includes(viewSettings.view))heldView=viewSettings.view
      if(fp.mode!=='third'||fp.blend!==0)fp.setView('third',{instant:true})
    }else if(viewSettings.view&&viewSettings.view!==fp.mode)fp.setView(viewSettings.view)
    const instant=dt===0
    if(instant)heldYaw=heldPitch=0
    else {
      heldYaw-=heldYaw/spread
      heldPitch-=heldPitch/spread
    }
    spread=max(1,spread-1)
    const swim=a.mode==='swim'
    const aerial=a.mode!=='ground'&&a.mode!=='land'&&!swim
    // Underground the eye is below the river's level by design; the
    // waterline clamp must not haul it back above the station ceiling.
    const water=undergroundAt(p)?null:a.water??(ctx.crossing?-22.2:null)
    const surface=water==null?-Infinity:water+.277
    const planar=Math.hypot(v.x,v.z)
    const speed=v.length()
    yawRest+=dt; pitchRest+=dt
    const power=aerial?smoothstep(speed,4,21):0
    const f=aerial?.23+.77*power:0
    flight=approach(flight,f,f>flight?5.7:4.6,dt)
    quick=approach(quick,smoothstep(speed,3.4,39),6,dt)
    // The boom floats in towards a diver as peripheral vision opens
    // up. Carry the spread around the first arc, including the release.
    const express=aerial?smoothstep(speed,35,108):0
    const falling=aerial?smoothstep(-v.y,14,73)*smoothstep(a.drop??0,7,96):0
    rush=approach(rush,express,express>rush?4.2:3.35,dt)
    plunge=approach(plunge,falling,falling>plunge?5.75:4.6,dt)
    const load=smoothstep(a.catchSpeed??0,46,102)*(1-smoothstep(a.catchAge??1,.19,.82))
    const pullKick=(a.pullQuality??0)*Math.sin(Math.PI*Math.min(1,(a.pullAge??9)/.5))
    if(load>.97&&a.hand&&a.catchAge<.04)curl=a.hand
    if(!load)curl=a.hand||1
    // The line's load presses the eye down through the bottom of an arc,
    // every catch nudges the lens, and the view draws breath over a crest.
    const taut=a.mode==='swing'&&!a.wall&&a.hoist==null?clamp(a.tension??0,0,1):0
    const level=1-smoothstep(abs(v.y)/max(speed,1),.3,.72)
    const weight=taut*level*smoothstep(speed,22,50)
    sag=approach(sag,weight,weight>sag?6.6:3.1,dt)
    if(a.anchor!==line){line=a.anchor;lineAge=0}
    else lineAge+=dt
    const caught=taut&&lineAge>.09&&lineAge<.24?smoothstep(speed,12,44):0
    // A zip line hauls her forward at once: a harder kick of the lens.
    const hauled=(a.move==='zip'||a.move==='point')&&a.anchor&&(a.moveAge??1)<.2?1.8:0
    const kick=max(caught,hauled)
    grab=approach(grab,kick,kick>grab?26:7,dt)
    const crest=a.mode==='air'&&!a.dive&&(a.releaseRise??0)>0
      ?(1-smoothstep(abs(v.y),2.5,12))*smoothstep(a.clearance??0,6,15)*smoothstep(planar,5,18):0
    ease=approach(ease,crest,crest>ease?3.4:5.2,dt)
    // Left and right are camera-relative. Chasing a strafe moves its own
    // reference frame and sends the player into a spiral. Keep the horizon
    // still while steering. Only a hands-free coast can follow the arc.
    const steering=abs(input.x??0)>.08||abs(input.y??0)>.08
    if(steering)yawRest=0
    // Facing the mark is the player's own ask, so it turns the head in
    // first person too; the unasked assists below rest there.
    if(facing>0&&mark&&!instant){
      // As with a hand on the view: start from the exact picture, and keep
      // the lens's own habits waiting until the turn is over.
      pitch+=tip+heed
      tip=heed=regard=0
      override=true
      yawRest=pitchRest=0
      // The eye swings round the player as it turns and the player flies
      // on, so the bearing is taken again each tick, the shorter way round,
      // and met on the last one. Past the limit of the tilt, stop there.
      const to=bearing(camera.position,mark)
      const before=smoothstep(faceTime-facing,0,faceTime)
      facing=facing-dt>1e-6?facing-dt:0
      const share=facing?(smoothstep(faceTime-facing,0,faceTime)-before)/(1-before):1
      yaw+=difference(to.yaw,yaw)*share
      pitch+=(clamp(to.pitch,fp.first?fpLowest:lowest,fp.first?fpHighest:highest)-pitch)*share
      // Leave a moment to steer for it before a hands-free coast brings
      // the view back round to the flight.
      if(!facing)yawRest=-1
      turning=0
      handRest=-1
      aimed=true
    }else facing=0
    // Where the view turns by itself. With the assist it follows: it comes
    // round behind the way the player is going (follow.js), in a race and
    // out of one, with the stick held or not. Without, only a hands-free
    // coast brings it round to the flight.
    if(lens.assist&&!fp.active){
      if(!instant&&!facing)trail(dt,input,aerial,p)
    }else{
      turning=0
      if(!fp.active&&!captured&&!steering&&aerial&&planar>4.5&&!a.wall&&!a.ascent){
        const turn=difference(Math.atan2(-v.x,-v.z),yaw)
        const guide=smoothstep(yawRest,.56,1.45)*smoothstep(planar,5,15)
        yaw+=clamp(turn*1.85,-1.42,1.42)*guide*dt
      }
    }
    // Couple again after the assists: the body turning with its
    // travel (swing arc, wall curve) drags a clamped look round
    // with it, and a mark turn cannot leave the neck range.
    if(fp.first&&!ctx.actor?.dancing){
      const coupled=coupleFpYaw(yaw,motor.yaw,{grounded:!aerial&&!swim&&!a.wall})
      yaw=coupled.yaw;motor.yaw=coupled.bodyYaw
      lens.yaw=yaw
    }
    // The aim's own heading, and the one the eye draws this tick.
    const cosAim=cos(yaw),sinAim=sin(yaw),aimForward=-v.z*cosAim-v.x*sinAim
    const drawYaw=yaw-heldYaw
    const cy=cos(drawYaw),sy=sin(drawYaw)
    const lateral=v.x*cy-v.z*sy
    const forward=-v.z*cy-v.x*sy
    if(aerial&&!captured&&!fp.active){
      const drop=clamp(-v.y/29,-.78,1.)
      const low=1-smoothstep((a.clearance??150)/max(-v.y,1),.18,.91)
      const angle=.225+.318*drop+.23*smoothstep(p.y,4,50)+plunge*(.31-.508*low)
      const aim=clamp(angle,.015,1.115)
      const adjust=approach(pitch,aim,(3.9+1.45*load)*flight*smoothstep(pitchRest,.36,1.18),dt)
      pitch+=clamp(adjust-pitch,-1.84*dt,1.68*dt)
      travel=max(travel,flight)
    }else if(!captured&&!fp.active&&travel>.2){
      const settle=smoothstep(pitchRest,.36,.93)
      if(settle>0)pitch=approach(pitch,clamp(pitch,-.24,.161),6*settle,dt)
      travel-=dt*.87
    }

    lens.yaw=yaw;lens.pitch=pitch
    lens.speed=speed;lens.flight=flight
    // With the mouse captured a long fall used to leave the street off
    // screen until impact. Tip the eye over the shoulder on a sustained
    // drop. Don't steer, alter the hook choice or fight a manual orbit.
    const descending=captured&&a.mode==='air'&&v.y<0&&!a.ascent
    if(!descending||a.drop<1)following=override=false
    else if(a.drop>(input.dive?9:32)&&a.clearance>36&&pitchRest>.77&&pitch>-.19)following=true
    const contact=a.clearance/max(-v.y,1)
    const diveAim=.59+.467*plunge-.5*(1-smoothstep(contact,.13,.84))
    // Track the upward tangent after the low point, then let the city
    // settle back into view at the crest. This moves the eye only. A
    // vertical mouse adjustment immediately takes over at the same angle.
    const lifting=aerial&&aimForward>4&&!a.wall&&!a.ascent&&
      (a.mode==='swing'&&a.tension>.12 || a.mode==='air'&&a.releaseRise>0)
    const pull=lifting?smoothstep(v.y,1,26)*smoothstep(aimForward,4,22)*
      smoothstep(pitchRest,.17,.59)*(1-smoothstep(pitch,.59,.96)):0
    const climb=-.066-.27*smoothstep(v.y/max(18,planar),.16,.88)
    const relax=following&&!override?max(0,diveAim-pitch):0
    const incline=fp.active?0:relax+clamp(climb-pitch,-.59,0)*pull
    const focusRate=incline>tip?(tip<0?4.15:3.31):5.35+1.75*pull
    tip+=clamp(approach(tip,incline,focusRate,dt)-tip,-(1.81+.48*pull)*dt,1.49*dt)
    // A long fall tips the view steeply down, at the street. In a race the
    // way on is ahead: hold the next mark inside a band of the frame, under
    // its upper edge and over the figure's head. Like the tip, this turns
    // the eye only: the heading, the steering and the choice of anchor stay
    // the player's, and a hand on the view takes it straight back.
    let keen=0
    aloft=aerial?aloft+dt:0
    if(mark&&!instant&&aerial&&!fp.active){
      const from=camera.position
      const mx=mark.x-from.x,mz=mark.z-from.z
      const away=Math.hypot(mx,mz)
      // How far the mark stands above the eye's own level. Taken over the
      // ground between them, it reads the same before a turn toward the
      // mark as after it.
      const rise=Math.atan2(mark.y-from.y,max(away,20))
      const frame=Math.tan(camera.fov*Math.PI/360)
      const view=pitch+tip
      // Too late to matter in the last moment before it: fly through on
      // a steady view.
      if(regard<.01||away>.35*max(planar,20)){
        // No higher than seven tenths of the way up: a mark far below lifts
        // the eye out of a dive, and one overhead tips it back. Close to,
        // a ring is large: its middle comes down so its top stays in.
        const high=.7-.2*(1-smoothstep(away,40,110))
        let want=min(0,max(-.4,Math.atan(high*frame)-rise)-view)
        // No lower than just over the head: a ring is flown through, and
        // its opening has to show past the figure. Not for one passing
        // underneath, which a look straight down would only chase.
        // Far off and almost straight down when it is first seen, it cannot
        // be lifted over the head: it shows under the shoes instead, until
        // it can.
        if(want===0&&!captured){
          const over=Math.atan(.4*frame)-rise
          below=Math.hypot(away,mark.y-from.y)>70&&(below?over>1.05:regard<.01&&over>1.15)
          // A look straight down makes her a dot on the street. It is kept
          // for a fall and for a mark she is closing on, which has to show
          // past her to be flown through. Hanging or climbing over a mark,
          // the view stays off the plan and the arrow at the frame's edge
          // points the way down.
          const closing=(mx*v.x+mz*v.z)/max(away,1)
          const deep=.8+.35*max(smoothstep(-v.y,12,30),smoothstep(closing,8,24))
          want=below?min(deep,Math.atan(-.45*frame)-rise)-view
            :max(0,min(deep,over)-view)*(1-smoothstep(-rise,.8,1.1)*(1-smoothstep(away,30,70)))
          // Stepping off an edge is not yet a flight: the look down comes
          // in over the first second in the air, not as the feet leave.
          if(want>0)want*=smoothstep(aloft,.3,1.2)
        }else below=false
        // With the mouse captured the pitch is the player's own choice: take
        // back no more than the fall added to it.
        if(captured)want=max(want,-max(0,tip))
        // Take up a first mark where it is. A new one, somewhere else, is
        // a jump to spread over the next moments.
        if(regard<.01)slack=0
        else if(abs(want-bend)>.04)slack+=bend-want
        bend=want
      }
      // A mark behind is the player's to turn to.
      keen=smoothstep(-(mx*sinAim+mz*cosAim)/max(away,.001),.1,.55)*smoothstep(pitchRest,.36,1.18)
    }
    regard=instant?0:approach(regard,keen,keen>regard?6:3.5,dt)
    slack=approach(slack,0,3,dt)
    // However the mark moves, the eye turns no faster than a head.
    heed=instant?0:heed+clamp((bend+slack)*regard-heed,-2.6*dt,2.6*dt)
    if(abs(heed)<1e-6)heed=0
    // A race can lead under a bridge deck or an elevated track. Look for
    // what will be overhead in the next moments and bring the eye down
    // under it beforehand, where it keeps the gap in view. Left high, the
    // boom meets the deck and can only pull in to a close-up.
    let cover=Infinity
    if((mark||roofed>0)&&!instant&&aerial&&speed>15&&!fp.active){
      for(let i=0;i<3;i++){
        const seconds=i*.2
        feet.set(p.x+v.x*seconds,p.y+1.2+v.y*seconds,p.z+v.z*seconds)
        if(i){
          // A wall in the way is not a ceiling.
          end.set(p.x,p.y+1.2,p.z)
          const run=end.distanceTo(feet)
          if(cast(end,feet,.2)<run-.001)break
        }
        end.copy(feet);end.y+=7
        const gap=cast(feet,end,.2)
        if(gap<6.99)cover=min(cover,gap)
      }
    }
    if(cover<Infinity){
      roof=Math.asin(clamp((cover-.3)/span,-.25,1))
      // The eye trails the figure out from under it.
      roofed=span/max(planar,10)+.12
    }else roofed-=dt
    const drawPitch=pitch-heldPitch
    duck=instant?0:duck+clamp((roofed>0?min(0,roof-drawPitch-tip-heed):0)-duck,-3.2*dt,1.6*dt)
    if(abs(duck)<1e-6)duck=0
    const sight=drawPitch+tip+heed+duck
    const close=1-smoothstep(zoom,1.3,3.85)
    const portrait=1-smoothstep(camera.aspect,.58,1.49)
    const sprint=smoothstep(planar,8,17.4)*(1-flight)*(swim?0:1)
    // A tall, narrow screen keeps its whole view of what is ahead and
    // above: the lens only draws in over a crest on a wide one.
    const calm=ease*(1-portrait)
    // On a tall, narrow screen the figure is already small across. Speed
    // opens the lens there but does not also carry the eye away.
    const wide=1-portrait
    const follow=zoom+(.98*wide+close*1.31)*flight+.28*quick*wide+.19*portrait+.4*sprint
      -.5*calm+.4*sag*wide
    const drawIn=rush*plunge
    const plungeArm=0.58*drawIn*smoothstep(zoom,2.7,4.38)
    const want=max(zoom-.52*drawIn,follow-min(follow-3.47+1.34*drawIn,1.61+1.26*drawIn)*(.62*rush+.38*plunge))-plungeArm
    const orbitUp=smoothstep(sight,.34,1.1)
    const seat=swim?water+.15-p.y:.948+.408*(1-orbitUp)+.18*close-.29*flight
    if(a.mode==='land'&&a.age<.018)shock=min(.17,a.impact*.006)
    shock=approach(shock,0,12,dt)
    // Float over stair treads, but keep the character in frame on a dive.
    const onFoot=swim?0:1-smoothstep(flight,.04,.42)
    const closeArm=onFoot*(1-smoothstep(arm,3.35,5.1))
    const walking=onFoot*(1-smoothstep(planar,3,8))*smoothstep(arm,1.58,2.71)
    const h=.14+.24*walking
    ground=aerial?p.y:clamp(approach(ground,p.y,19-11*walking,dt),p.y-h,p.y+h)
    // The capsule clears a curb before the leading foot takes the
    // weight. Let the eye rise with the step over both footfalls.
    stepHeight=aerial?p.y:clamp(approach(stepHeight,ground,8.5,dt),p.y-h,p.y+h)
    const lift=seat+(ground-p.y)*(1-walking)-shock-.26*sag*(1-portrait)
    height=instant?lift:approach(height,lift,14,dt)
    lead=instant?.37:approach(lead,.37*(1-flight)*(1-orbitUp)*(1-portrait*.73)*(1-close)
      +clamp(lateral*.036,-.79,.79)*flight,7,dt)
    slide=approach(slide,flight*clamp(forward*.012,-.25,.42),7,dt)
    const bank=-.078*flight*clamp(lateral/15,-1,1)+.047*rush*clamp(panRate,-1,1)
    roll=approach(roll,clamp(bank+.077*load*curl,-.136,.136),6.1,dt)
    const pivot=1.17+(clamp(height,.77,1.48)-1.17)*smoothstep(arm,.33,1.54)
    chest.copy(p);chest.y+=pivot+(stepHeight-p.y)*walking
    if(swim){
      const reach=.12*smoothstep(a.age,.05,.36)
      chest.x+=Math.sin(motor.yaw)*reach
      chest.z+=Math.cos(motor.yaw)*reach
      chest.y=clamp(chest.y,water+.115,water+.15+.34*max(0,arm-.42))
    }
    // Rest the camera on a sprung arm. Interpolate the shoulder in world
    // space so that boot contact, a step or a catch doesn't kick the view.
    if(instant)tail.copy(chest)
    else {
      const hold=smoothstep(arm,.85,3.8-1.4*closeArm)
      shoulder.copy(chest)
      tail.lerp(chest,1-exp(-dt*(19+12*flight)))
      chest.lerp(tail,hold*(.68-.25*flight-.16*drawIn+.32*closeArm))
      const distance=chest.distanceTo(shoulder)
      if(distance>.07){
        const space=cast(shoulder,chest,.195)
        if(space<distance)chest.lerp(shoulder,1-space/distance)
      }
    }
    clearancePass.lean(p,chest,sy,cy,arm,dt)
    // Look just beyond the current spin, and along the velocity of the
    // runner. A camera approaching the edge of a column has to start moving
    // before its own centre encounters the column.
    const rotating=instant?0:clamp(difference(drawYaw,lastYaw)/dt,-4,4)
    panRate=approach(panRate,rotating,18,dt)
    const momentum=clamp(panRate*.75+.25*rotating,-4,4)
    lastYaw=drawYaw
    const length=want-slide
    span=length
    // A low, nearly horizontal orbit at the waterline. Let the user look
    // up again as soon as the camera will clear a crest.
    function floorAngle(){
      let minPitch=-1.13
      if(water!=null){
        // Anticipate the floor through a fast, downward flight. The last
        // .3 s of a dive can span fifteen metres.
        const hit=v.y<-.001?clamp((chest.y-surface+.124)/-v.y,0,.35):0
        for(let i=0;i<=4;i++){
          const dtLook=hit*i*.25
          const y=max(surface-.124,chest.y+min(0,v.y)*dtLook)
          const slope=clamp((surface-y)/length,-.998,.99)
          minPitch=max(minPitch,Math.asin(slope)-dtLook*3.65)
          if(v.y>=0||y<=surface-.124)break
        }
      }
      bankLimit=instant?minPitch:max(minPitch,bankLimit-3.46*dt)
      return bankLimit
    }

    // At a grazing angle along a wall the shoulder itself can be behind
    // the brickwork. Give up that offset before shortening the boom.
    const room=1-smoothstep(flight,.05,.48)
    let tuck=0
    if(room>0&&lead>0){
      function measure(sign){
        end.set(chest.x+cy*sign,chest.y,chest.z-sy*sign)
        const span=cast(chest,end,.214)+.214
        // A clear one-metre cast can come back a few ulps short as
        // the camera turns. Don't treat that noise as a wall.
        const clear=span>=1.214-1e-5
        if(clear&&abs(shield)<.05)return 0
        // The change in clearance one metre behind the runner gives
        // the slant of the wall. Let the shoulder cross the centreline.
        corner.set(chest.x+sy,chest.y,chest.z+cy)
        end.set(corner.x+cy*sign,corner.y,corner.z-sy*sign)
        const rear=cast(corner,end,.105)+.105
        // As we round the corner the boom still needs to edge past
        // the end of the wall, even after the runner is in the clear.
        if(clear)return rear>=1.105-1e-5?0:sign*max(0,1.12-rear+sign*lead)
        const shift=clamp((span-rear)*length*1.05,-.19,min(1.03,length*.237))
        const space=.593+.397*(1-smoothstep(span,.605,.896))
        return sign*max(0,shift+space-span+sign*lead)
      }
      tuck=room*(measure(1)||measure(-1))
    }
    shield=instant?tuck:approach(shield,tuck,abs(shield)<abs(tuck)?16:7,dt)
    const offsetShoulder=clamp(lead-shield,-length*.24,length*.24)
    const extent=min(length,1.65+1.6*smoothstep(flight,0,.36))
    function test(origin,azimuth,elevation,width=.169,seconds=0){
      const side=offsetShoulder*max(0,cos(elevation))*smoothstep(arm,.18,.92)
      const d=length*cos(elevation)
      end.set(origin.x+cos(azimuth)*side+sin(azimuth)*d,origin.y+sin(elevation)*length,
        origin.z-sin(azimuth)*side+cos(azimuth)*d)
      boom.subVectors(end,origin)
      return cast(origin,end,width,true,min(seconds,.21))
    }
    function project(seconds){
      projected.copy(chest).addScaledVector(v,seconds)
      // On steep descents the feet follow the roof with zero vertical
      // velocity. Forecast that drop before the ridge hides the runner.
      if(a.grade&&a.grade.lengthSq()>.9)projected.y+=min(0,a.grade.dot(v))*seconds
      if(a.mode==='vault')projected.y=chest.y+max(-.04,v.y*seconds)
      const distance=chest.distanceTo(projected)
      if(distance>.003){
        let limit=cast(chest,projected,.33,false)
        // Probe only a descent. On a tram the roof travels with the feet,
        // so a low cast against its current height would stop too soon.
        if(v.y<0&&projected.y<chest.y-.02&&!a.support?.y){
          feet.copy(p);feet.y+=.37
          end.copy(projected);end.y-=pivot-.37
          limit=min(limit,cast(feet,end,.33,false))
        }
        if(limit<distance){
          const bottom=projected.y
          projected.lerp(chest,1-limit/distance)
          // A strike against brick stops the horizontal approach, but
          // the runner keeps falling. Follow the wall down to the floor.
          if(a.mode==='air'&&v.y< -6&&forward< -.6*v.y&&length>5&&projected.y>bottom+.12){
            feet.copy(projected);feet.y-=pivot-.37
            end.copy(feet);end.y=bottom-pivot+.37
            projected.y-=cast(feet,end,.31,false)
          }
        }
      }
      return projected
    }
    // A solid wall rises up into a pressure zone below about three metres.
    // Try an arc across its eaves before retracting into a close-up.
    const horizon=flight*.25+(1-flight)*.325
    const direct=test(chest,drawYaw,sight)
    // Passing traffic can cross a stationary view. Look slightly less
    // far ahead for it because the vehicle can turn at the corner.
    const moving=!instant&&(speed>.2||abs(momentum)>.11||p.y< -11)
    const traffic=horizon*.84
    const next=moving?test(project(.5*horizon),drawYaw+momentum*.5*horizon,sight,.169,traffic*.5):direct
    const far=moving?test(project(horizon),drawYaw+momentum*horizon,sight,.169,traffic):direct
    let target=sight
    // The assist looks for room to the side, not for a view from above.
    const top=lens.assist?max(sight,steep+(over-steep)*smoothstep(stuck,.5,1)):maxPitch
    // A parked car needs a little more room to release the boom than
    // to raise it. Otherwise the eye can drop and have to retract again
    // while the far corner of the car still crosses the orbit.
    const raised=walking>.2&&(tilt>.03||tiltSpeed>.21)
    function clear(origin,az,range,seconds=0){
      if(range>=length-.001)return sight
      let best=sight,score=range
      // Under a shallow canopy it can be worth tipping up even when
      // there isn't enough headroom to reach the full length.
      const cost=.27+1.07*smoothstep(range,.33,1.28)
      const end=top
      let low=sight,high=sight
      for(let i=1;i<12;i++){
        high=min(end,sight+.048*i+.022*i*i)
        const open=test(origin,az,high,.169,seconds)
        if(open>=extent){
          if(range>extent&&high-sight>(raised?.23:.18))break
          if(open>=length-.001||range<extent){
            const goal=range<extent?extent:length-.007
            for(let j=0;j<5;j++){
              const middle=(high+low)/2
              if(test(origin,az,middle,.169,seconds)<goal)low=middle
              else high=middle
            }
            if(range<extent||high-sight<(length-range)*.117+(walking>.2?min(.042,tilt):0)){
              // Clear the projecting edge before pulling the view
              // straight up, so the actor's silhouette stays readable.
              const lift=.173*(1-smoothstep(speed,1.8,7.2))*smoothstep(high,1.13,1.37)*(1-smoothstep(high,1.61,2.13))
              return high+.049+lift
            }
          }
        }
        if(open-cost*(high-sight)>score){
          score=open-cost*(high-sight)
          best=high
        }
        if(high>=end||range>extent&&high-sight>.23)break
        low=high
      }
      return range<1.52?best:sight
    }
    const slope=clear(chest,drawYaw,direct)
    target=slope
    // A low ledge can pass under the sprung pivot as the runner
    // approaches. Ease over it before it masks the jacket.
    if(a.mode==='ground'&&planar<5&&arm<3){
      focus.copy(p);focus.y+=1.1
      const low=test(focus,drawYaw,sight,.089)
      if(low<1.12)target=max(target,min(.77,clear(focus,drawYaw,low)))
    }
    if(moving){
      target=max(target,clear(project(horizon*.5),drawYaw+momentum*horizon*.5,next,traffic*.5)-.048,
        clear(project(horizon),drawYaw+momentum*horizon,far,traffic)-.29)
    }
    let edge=Infinity,near=Infinity
    // A planted foot can start down a steep roof while the shoulder
    // still floats above its ridge. Look one stride ahead for that pitch.
    if(a.sample&&forward>5&&planar>8){
      const grade=a.sample(p.x+v.x*.038,p.z+v.z*.038)?.grade||a.grade
      if(grade&&grade.dot(v)< -13){
        const rise=grade.x*sy+grade.z*cy
        if(rise>1.04){
          target=max(target,Math.atan(rise)-.08)
          near=edge=.96
        }
      }
    }
    // If the camera is backing over a roof, the feet can touch its
    // side while the shoulder still clears the top. Probe the low side
    // of the runner's trajectory before the line of sight disappears.
    if(moving&&forward<-.8&&v.y<0&&a.mode==='air'&&sight<1.2&&rush<.35){
      for(let i=1;i<=5;i++){
        const seconds=i*.27/5
        const drop=max(-max(0,a.clearance),v.y*seconds-11.75*seconds*seconds)
        projected.set(p.x+v.x*seconds,p.y+.89+drop,p.z+v.z*seconds)
        feet.copy(p);feet.y+=.89
        const delta=projected.distanceTo(feet)
        const space=cast(feet,projected,.35,false)
        if(space+.001<delta)projected.lerp(feet,1-space/delta)
        const direction=drawYaw+momentum*seconds
        const low=test(projected,direction,sight,.093,seconds)
        if(low>=min(length,1.51))continue
        const gain=test(projected,direction,1.12,.11,seconds)-low
        if(gain>.66)target=max(target,min(1.12,clear(projected,direction,low,seconds)+.08)-.3*seconds)
        edge=min(edge,low+seconds*14+(gain>.66?4:0))
      }
    }
    // When the boom is under a ledge, don't start tilting up to
    // anticipate its far edge. Let the camera pass underneath first.
    const under=tilt<.1&&(a.mode==='air'||a.mode==='swing')&&planar>8&&direct<1.6
    // On foot the requested angle can still see past a low crossbeam.
    // Don't lift a clear sight line into a predicted obstruction.
    const passing=a.mode==='ground'&&direct>=length-.001&&target>sight
    if((under||passing)&&sight>.85&&test(chest,drawYaw,Math.PI*.5)<1.45)target=sight
    // As the body passes a storefront awning, keep the eye from
    // rising onto the canvas just before the runner drops under it.
    const canopy=v.y<0&&a.mode==='air'?smoothstep(p.distanceTo(motor.position),.05,.8):0
    if(canopy&&v.y< -6&&sight+tilt>.4)target=sight
    // Under a deck there is nothing to gain by rising to look over it.
    if(duck< -.02)target=sight
    const desired=min(top-sight,max(0,target-sight))
    if(desired>tilt)wait=.059
    else wait-=dt
    if(instant)tilt=desired
    else {
      const wanted=desired>tilt||wait<=0?desired:tilt
      // A brief graze at speed should lift the view gently. A tall wall
      // or a slow climb still calls for the full correction.
      const graze=(1-smoothstep(desired,.26,.59))*smoothstep(speed,21,49)
      const rate=wanted>tilt?22-16*graze:6.2
      const velocity=clamp((wanted-tilt)*rate,-2.85,4.6)
      tiltSpeed=approach(tiltSpeed,velocity,velocity>tiltSpeed?31-21*graze:23,dt)
      tilt=clamp(tilt+tiltSpeed*dt,0,maxPitch-sight)
    }
    const angle=max(min(sight+tilt,maxPitch),floorAngle())
    let anticipate=min(length+.11,edge)
    if(moving){
      const span=max(horizon,.32)+smoothstep(arm,5.75,10.)*.102
      for(let i=1;i<=11;i++){
        const seconds=i*span/11
        const dest=project(seconds)
        const open=test(dest,drawYaw+momentum*seconds,angle,.237,seconds)
        if(i<=2||i===3&&a.mode==='jump'&&v.y>12)near=min(near,open)
        if(open>=length)continue
        // The body can reach a wall before the predicted turn finishes.
        // Split the difference between those arrival times.
        const arrival=speed>.2?min(seconds,chest.distanceTo(dest)/speed):seconds
        anticipate=min(anticipate,open+.5*(arrival+seconds)*(5.9+flight*5.8))
      }
    }
    // When dropping past a shop canopy, a high boom extending over
    // the fabric has to come straight back in under the valance. Keep
    // the eye with the body during that short pass.
    if(canopy){
      const high=smoothstep(angle,0,.4)*smoothstep(-v.y,1,7)
      anticipate=min(anticipate,1.22+(1-canopy*high)*length)
    }
    // Keep the boom inside the alley while climbing beside a fire
    // escape. The opposite wall carries a projecting sill at each floor.
    const brick=a.ironwork ? a.wall : a.ironCast
    if(brick){
      end.copy(chest).addScaledVector(brick,length+.92)
      anticipate=min(anticipate,cast(chest,end,.22,false)-.72)
    }
    // The spacing of the probes can straddle a thin cable at speed.
    // Keep one tick of overlap so the arm needn't stop and start.
    const predicted=instant?anticipate:min(anticipate,previousProbe)
    previousProbe=anticipate
    const safe=test(chest,drawYaw,angle)
    const total=boom.length()
    // Reserve the tightest close-up for a confirmed contact.
    const limit=max(.03,min(max(1.55,predicted),safe+.001<total?safe-.018:safe))
    if(instant)arm=limit
    else {
      // An occluder touching the sightline may be a wire, a corner that
      // sweeps past for two frames, or a wall. First shorten the boom at
      // a bounded speed. Sweep the eye itself so it cannot enter a wall.
      const press=smoothstep(arm-limit,.54,3.05)
      // A jump under an overhang can put the lens behind a wall in
      // two probes. During a dive the boom is already pulling in.
      const imminent=smoothstep(arm-min(safe,near),.6,1.7)*smoothstep(arm-limit,1,2.3)
      const urgency=imminent*(aerial?1-rush:.67)
      const inward=15+flight*13+press*(20+5*flight)+urgency*(28-18*flight)
      // Brake before the extension stop on a close orbit.
      const spring=24+20*urgency-(limit>arm?16*closeArm:0)
      const dv=clamp((limit-arm)*spring,-inward,7+flight*6)
      reachSpeed=approach(reachSpeed,dv,dv<reachSpeed?25+130*urgency:18,dt)
      // Brake through a reversal, keeping the shoulder clear at short range.
      const coast=dt*7*smoothstep(arm,1.4,2.5)
      arm=clamp(arm+reachSpeed*dt,max(.09,min(arm-coast,limit)),total)
    }
    const located=camera.position
    goal.copy(chest).addScaledVector(boom,arm/total)
    if(!instant)nudge.multiplyScalar(exp(-11*dt))
    nudge.clampLength(0,arm*.42)
    if(nudge.lengthSq()<1e-6)nudge.set(0,0,0)
    goal.add(nudge)
    // When a fast turn carries the sight line round a corner, the runner
    // can clear its edge several frames before the camera. Slide the eye
    // across the image plane, leaving the player's aim completely alone.
    // Check the whole sight line as well as the path of the lens itself.
    function clearView(point){
      return cast(chest,point,.13)+.001>=chest.distanceTo(point)&&
        cast(focus,point,.055)+.001>=focus.distanceTo(point)&&
        cast(located,point,.124)+.001>=located.distanceTo(point)
    }
    function slideEye(){
      focus.copy(p);focus.y+=1.1
      if(arm<=safe+.001&&!nudge.lengthSq()&&
          cast(focus,goal,.066)+.001>=focus.distanceTo(goal))return true
      if(clearView(goal))return true
      right.set(cy,0,-sy)
      up.crossVectors(boom,right).normalize()
      const width=min(.96,.246*arm)
      const depth=arm
      let best=Infinity
      for(let retreat=0;retreat<min(.95,depth-.18);retreat+=.33){
        if(retreat>best)break
        centre.copy(chest).addScaledVector(boom,(depth-retreat)/total)
        for(let j=0;j<rays.length;j++){
          const [x,y]=rays[j]
          const size=(1-abs(y)*.33)*width*(1-retreat/depth)
          if(j>=4&&best<.36)break
          perp.copy(right).multiplyScalar(x).addScaledVector(up,y)
          tryEye.copy(centre).addScaledVector(perp,size)
          if(!clearView(tryEye))continue
          let lo=0,hi=size
          for(let k=0;k<5;k++){
            const mid=(lo+hi)*.5
            tryEye.copy(centre).addScaledVector(perp,mid)
            if(clearView(tryEye))hi=mid
            else lo=mid
          }
          tryEye.copy(centre).addScaledVector(perp,hi)
          const shift=tryEye.distanceTo(goal)
          if(shift>.55)continue
          const cost=shift+.28*hi+.21*retreat
          if(cost>=best)continue
          best=cost
          arm=depth-retreat
          bias.copy(perp).multiplyScalar(hi)
        }
      }
      if(best===Infinity)return false
      nudge.copy(bias)
      goal.copy(chest).addScaledVector(boom,arm/total).add(nudge)
      return true
    }
    if(!instant&&!slideEye()){
      nudge.set(0,0,0)
      goal.copy(chest).addScaledVector(boom,arm/total)
      const gap=located.distanceTo(goal)
      const clearance=cast(located,goal,.14)
      if(clearance+.001<gap){
        // A corner can sweep through the sight line long before it reaches
        // the camera. Walk the available axes of its face. This leaves the
        // subject a little off centre rather than skipping several metres.
        stop.lerpVectors(located,goal,max(0,clearance-.003)/gap)
        prior.copy(boom).multiplyScalar(1/total)
        track.subVectors(chest,stop)
        corner.copy(stop).addScaledVector(prior,-min(max(0,-track.dot(prior)),.43))
        const step=cast(stop,corner,.134)
        stop.addScaledVector(prior,-step)
        for(const k of ['y','x','z']){
          corner.copy(stop)
          corner[k]=goal[k]
          let d=corner[k]-stop[k]
          if(abs(d)<.001)continue
          const n=cast(stop,corner,.131)
          stop[k]+=Math.sign(d)*max(0,n-.001)
        }
        track.subVectors(stop,chest)
        const depth=track.dot(prior)
        perp.copy(track).addScaledVector(prior,-depth)
        const offset=perp.length()
        const target=min(.14*max(.8,depth),.79)
        if(depth>.12&&offset<target && cast(chest,stop,.07)>track.length()-.09){
          arm=depth
          goal.copy(stop)
        }else{
          arm=max(.09,min(arm,safe-.018))
          goal.copy(chest).addScaledVector(boom,arm/total)
        }
      }
    }
    if(arm<1.25&&!swim){
      // Do not retain a lagging shoulder in a tight close-up.
      focus.copy(p);focus.y+=1.1
      track.subVectors(focus,chest)
      corner.copy(goal).addScaledVector(track,1.-smoothstep(arm,.42,1.25))
      if(cast(goal,corner,.116)+.001>=goal.distanceTo(corner))goal.copy(corner)
    }
    clearancePass.place(p,goal,sy,cy,angle,length,arm,dt,surface,reframe,abs(rotating)<.01&&pitchRest>dt)
    const push=clamp(arm/max(.01,total),0,1)
    camera.position.copy(goal)
    camera.position.y=max(surface,street(goal.x,goal.z)+.14,camera.position.y)
    let aim=0
    if(!instant&&aerial&&arm<3&&angle>.34){
      // Under a fire escape the boom may be looking down from a low
      // ceiling. Hold the jacket in frame while sliding under the steel.
      track.subVectors(camera.position,p)
      const back=sy*track.x+cy*track.z
      const centre=angle-Math.atan2(track.y-1.31,back)
      const pad=Math.atan(.3*Math.tan(camera.fov*Math.PI/360))
      if(back>0)aim=clamp(centre-pad,0,.455)*smoothstep(angle,.34,.84)*(1-smoothstep(arm,1.7,3))
    }
    const delta=clamp((aim-reframe)*29,-1.27,4.65)
    const change=angle+camera.rotation.x-reframe
    const reserve=4.35*dt
    reframe+=clamp(delta*dt,min(0,change-reserve),max(0,change+reserve))
    if(reframe<.0001)reframe=0
    // Subway speed feel (expansion/train-feel.js, published by the
    // subway on ctx): the car's sway and roll, tied to the train's
    // speed. The roll is about the car's long axis, so it signs by
    // how much of that axis the view looks along -- full facing
    // along the car either way, none looking across it. Gated on
    // depth so a stale amount can never sway the surface camera if
    // a ride ends by teleport or a race starts.
    const tf=p.y<-18.6?ctx.trainFeel:null
    const tfRoll=tf?tf.roll*(-sin(drawYaw)*tf.axisX-cos(drawYaw)*tf.axisZ):0
    camera.rotation.set(-angle+reframe,drawYaw,roll+tfRoll,'YXZ')
    const widen=smoothstep(1-push,.12,.88)*18
    const portraitLens=(1-smoothstep(zoom,1.16,2.97))*(1.-flight)*(1.-portrait)
    const framing=44+15*portrait+flight*7.4+quick*7.2+widen+11.3*rush+1.8*load-7.5*portraitLens+3.3*sprint
      +4.6*sag+2.6*grab-4.8*calm+2.4*pullKick
    // First person, blended over the boom's pose above. The boom keeps
    // running underneath -- its state stays warm for the step back, and
    // the blend is the whole transition -- so the cost is this arithmetic.
    // The actual rigged body is drawn in every A/B/C variant, head
    // kinds discarded in its own shader once the blend is mostly
    // in (layers.js fpBody=1): arms from the real shoulders, chest
    // and legs looking down, equipped suit throughout.
    if(dt>0){
      // The sideways pull in the world, not the view's frame: turning
      // the head alone must not lean it.
      const accel=clamp(((v.x-prevVel.x)*cy-(v.z-prevVel.z)*sy)/dt,-40,40)
      lateralAccel=approach(lateralAccel,accel,7,dt)
    }
    prevVel.copy(v)
    const wallNormal=a.runWall||a.wall
    if(dt>0)pitchRate=approach(pitchRate,clamp((drawPitch-prevPitch)/dt,-12,12),10,dt)
    prevPitch=drawPitch
    const fpEase=fp.update(instant?0:dt,{speed,planar,vy:v.y,mode:a.mode,move:a.move,
      grounded:!aerial&&!swim,wall:!!a.wall,tension:a.tension??0,lateral,forward,
      lateralAccel,inputX:input.x??0,handRest,impact:a.impact??0,load:sag,
      catchSpeed:a.catchSpeed??0,yawRate:panRate,
      // The body's turn (flip/barrel/twist/tumble) and the combat
      // pose envelope, so the camera goes round and shoulders with
      // the body; lookRate feeds the motion-blur ask.
      turn:ctx.actor?.bodyTurn??null,combat:a.combat??null,
      lookRate:Math.hypot(panRate,pitchRate),lookYawRate:panRate,lookPitchRate:pitchRate,
      // FP realism hooks: look-down torso lean + dodge lean roll.
      lookPitch:drawPitch,dodge:ctx.actor?.free?.dodge??0,
      dodgeSide:(input.x??0)<0?-1:1,
      wallSide:wallNormal?clamp(-(wallNormal.x*cy-wallNormal.z*sy),-1,1):0})
    const fpCam=viewSettings.fpCam??'body'
    // Real body drawn in FP, head hidden (layers.js); A/B/C alike.
    ctx.actor?.setFirstPersonBody?.(fpEase>.08?1:0)
    let wantFov=framing,fpNearPlane=0
    if(fpEase>0){
      // The eye is the rig's own eyes, exact, read after the actor
      // animated this tick (play.js orders animate before the
      // lens): one shared transform, so swing momentum can never
      // carry the body in front of a stationary camera, and a
      // flip carries the eye round with the head.
      eyeAt(eyeGoal,p,ctx.actor?.eyes,{swim,wall:!!a.wall||a.move==='wallrun'})
      // A few centimetres in front of the rig's eyes, toward where
      // the player is looking, so the eye sits ahead of the hidden
      // head rather than inside the neck seal; one short cast
      // keeps that lead out of a wall the face is pressed to, and
      // only ever shortens the lead -- it never pulls the eye
      // back toward the body base.
      const lead=fpCam==='bodycam'?.18:.07
      boomPos.copy(eyeGoal)
      // Lead along the body's own forward, not the look: looking
      // sideways, a look-ward lead pushed the eye into the
      // shoulder; body-ward it stays ahead of the chest seal.
      eyeGoal.x+=sin(motor.yaw)*lead
      eyeGoal.z+=cos(motor.yaw)*lead
      eyeGoal.y+=fpCam==='bodycam'?-.12:.02
      if(wallNormal)eyeGoal.addScaledVector(wallNormal,.05)
      const leadAway=boomPos.distanceTo(eyeGoal)
      if(leadAway>.02){
        const clear=cast(boomPos,eyeGoal,.05)
        if(clear<leadAway)eyeGoal.lerpVectors(boomPos,eyeGoal,Math.max(0,clear)/leadAway)
      }
      eyeGoal.sub(p)
      // Eye locked rigidly to the head every tick: no lag, so
      // swing momentum can never carry the body in front of a
      // stationary camera (Nathan 2026-12-24 and 20:40).
      eyeOffset.copy(eyeGoal);eyeReady=true
      eye.copy(p).add(eyeOffset)
      eye.y+=fp.state.bobY+fp.state.dip
      eye.x+=cy*fp.state.bobSide
      eye.z+=-sy*fp.state.bobSide
      // Never under the water. The street clamp is the boom's:
      // applied to the eye it lifted the camera off the head at
      // the bottom of a low swing while the body stayed low --
      // the body going ahead of the cam. In first person the
      // eye is the head, street or no street.
      eye.y=max(eye.y,surface)
      boomPos.copy(camera.position)
      camera.position.lerpVectors(boomPos,eye,fpEase)
      const fpYaw=drawYaw+fp.state.yawAhead+fp.state.turnYaw+fp.state.lagYaw
      // The look stays clamped; the body's turn rides on top of it
      // unclamped, so a front flip pitches the view down, under and
      // back up while the player's own pitch never leaves its range.
      const fpPitch=clamp(drawPitch,fpLowest,fpHighest)+fp.state.pitchAhead+fp.state.turnPitch+fp.state.lagPitch
      camera.rotation.set(
        (-angle+reframe)+(-fpPitch-(-angle+reframe))*fpEase,
        drawYaw+wrapAngle(fpYaw-drawYaw)*fpEase,
        roll+(fp.state.roll+fp.state.turnRoll-roll)*fpEase+tfRoll,'YXZ')
      // A tall screen keeps some width: the vertical field opens as the
      // aspect narrows, as the boom's framing does.
      const fpFov=fp.fov()+(fpCam==='vr'?14:0)+clamp(1.2-camera.aspect,0,.75)*16
      wantFov=framing+(fpFov-framing)*fpEase
      lens.focus=max(.6,arm)+(7-max(.6,arm))*fpEase
      lens.rise=(angle-reframe)+(fpPitch-(angle-reframe))*fpEase
      // How far the view has turned from the body's facing: the body
      // faces the view when motor.yaw is the view's yaw plus PI (the
      // rig's forward is its local +Z, the camera's is -Z).
      const turn=Number.isFinite(motor.yaw)?wrapAngle(fpYaw-motor.yaw+Math.PI):0
      fpNearPlane=fpNear(fpPitch,turn,eye.y-p.y)
    }else{
      lens.focus=max(.6,arm)
      lens.rise=angle-reframe
    }
    if(tf&&tf.amount>0){
      // Lay the sway across the car (perpendicular to its axis) and
      // the heave under it, on whichever pose the blend settled.
      // Centimetres: it moves the eye with the car, never through
      // its walls. The field opens less on the boom than in the
      // eyes -- the boom's framing already widens with the planar
      // speed the pin gives it (the sprint term), first person
      // barely does at train pace.
      camera.position.x+=-tf.axisZ*tf.sway
      camera.position.z+=tf.axisX*tf.sway
      camera.position.y+=tf.heave
      wantFov+=tf.fov*(.45+.55*fpEase)
    }
    const nearPlane=TP_NEAR+(fpNearPlane-TP_NEAR)*fpEase
    const fov=instant?wantFov:approach(camera.fov,wantFov,8,dt)
    if(abs(camera.fov-fov)>.0001||abs(camera.near-nearPlane)>.0005){
      camera.fov=fov
      camera.near=nearPlane
      camera.updateProjectionMatrix()
    }
    lens.arm=arm
    camera.updateMatrixWorld()
  }
  reset()
  return lens
}

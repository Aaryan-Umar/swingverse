import * as T from 'three'
import { acrobat } from './acrobat.js'
import { windup, setWeight, sweep } from './windup.js'
import { repertoire } from './performance.js'
import { tightrope, leaveCable, perch, footing, counterpoise, reach } from './balance.js'
import { landingOf } from './phases.js'
import { V, Y, Z, PI, TAU, sin, cos, abs, min, max, sqrt, smooth, sat, mix } from './atelier.js'

const clamp = T.MathUtils.clamp
const wrap = a => Math.atan2(sin(a),cos(a))
const fract = n => n-Math.floor(n)
const Q = () => new T.Quaternion()
const aim = (pitch,yaw,roll) => Q().setFromEuler(new T.Euler(pitch,yaw,roll,'YXZ'))
const turn = (axis,angle) => Q().setFromAxisAngle(axis,angle)
const damp = (a,b,k,dt) => mix(a,b,1-Math.exp(-k*dt))
const walkSpeed=2.55, runSpeed=7.6, topSpeed=17.4
const resumeSpan=.108
const brakeWeight=speed=>smooth(topSpeed,topSpeed+3.1,speed)

// The two lengths, knee axis and A-pose are read from the *bind* skeleton.
// The file actually arrives partway through a stride, wearing heels.
function skeleton({bones,bind}) {
  const joints = {}
  for(const [i,b] of bones.entries()) {
    const p=V(), q=Q()
    if(b.name!=='root') bind[i].decompose(p,q,V())
    const parent=joints[b.parent.name]
    const joint=joints[b.name]={p,q,goal:q.clone(),b,parent}
    const inv=parent ? parent.q.clone().invert() : Q()
    b.position.copy(p)
    if(parent) b.position.sub(parent.p).applyQuaternion(inv)
    b.quaternion.copy(inv).multiply(q)
    joint.local=b.quaternion.clone()
  }
  function pose(name,rotation) {
    const {b,parent,goal,q}=joints[name]
    goal.copy(rotation).multiply(q)
    b.quaternion.copy(parent.goal).invert().multiply(goal)
  }
  function leg(side) {
    const key=side>0 ? '_l' : '_r'
    const thigh='upperleg'+key, shin='lowerleg'+key, foot='foot'+key, ball='ball'+key
    const A=joints[thigh].p, B=joints[shin].p, C=joints[foot].p
    const upper=A.distanceTo(B), lower=B.distanceTo(C)
    const pivot=V(0,-.065,.129)
    function segment(a,b) {
      const dir=b.clone().sub(a).normalize()
      const axis=Z.clone().cross(dir).normalize()
      const frame=new T.Matrix4().makeBasis(axis,dir.clone().negate(),axis.clone().cross(dir).negate())
      return Q().setFromRotationMatrix(frame).invert()
    }
    const up=segment(A,B), down=segment(B,C)
    const socket=A.clone().sub(joints.hip.p)
    function solve(start,end,yaw,pitch,bend,knee,slope) {
      const axis=end.clone().sub(start)
      const d=axis.length()
      axis.normalize()
      const along=(upper*upper-lower*lower+d*d)/(2*d)
      const bendAxis=V(sin(knee),0,cos(knee)).cross(axis).normalize()
      const offset=axis.clone().cross(bendAxis).multiplyScalar(sqrt(max(0,upper*upper-along*along)))
      const joint=start.clone().addScaledVector(axis,along).add(offset)
      function orient(name,a,b,rest) {
        const y=a.clone().sub(b).normalize()
        const z=bendAxis.clone().cross(y)
        pose(name,Q().setFromRotationMatrix(new T.Matrix4().makeBasis(bendAxis,y,z)).multiply(rest))
      }
      orient(thigh,start,joint,up)
      orient(shin,joint,end,down)
      const sole=aim(pitch,yaw,0), toe=aim(pitch-bend,yaw,0)
      if(slope){
        sole.premultiply(slope)
        toe.premultiply(slope)
      }
      pose(foot,sole)
      pose(ball,toe)
      // Move the toe rotation centre from the original heel rig into the sneaker.
      joints[ball].b.position.copy(joints[ball].p).sub(C).sub(pivot).applyQuaternion(toe)
        .add(pivot.clone().applyQuaternion(sole)).applyQuaternion(joints[foot].goal.clone().invert())
      return joint
    }
    return {side,socket,reach:upper+lower,solve,anchor:V(),ankle:V(),hip:V()}
  }
  return {joints,pose,legs:[leg(1),leg(-1)],touchdown}
}

// Aim, hold and release. The eyes find each landmark before the chin follows.
const sights=[
  [1.57,4.1,.41,.11,.46],[4.45,5.58,.12,-.12,-.16],
  [7.31,10.5,-.51,.18,.23],[11.35,13.18,-.11,-.14,-.48],
  [15.24,17.7,.28,.025,.08],[18.95,21.2,-.19,.18,.54]
]
const blinks=[1.61,5.8,7.34,11.31,11.62,15.33,18.92]
function attention(t,move,run,dash,steer,height,arrival,emotion) {
  const time=t%22.8
  let h=0, v=0, eyeX=0, eyeY=0, brow=0, blink=0
  for(const [a,b,x,y,expr] of sights) {
    if(time<a || time>b+1) continue
    const focus=smooth(a,a+.084,time)-smooth(b,b+.113,time)
    const follow=smooth(a+.07,a+.44,time)-smooth(b+.062,b+.61,time)
    const linger=smooth(a+.53,a+.96,time)-smooth(b,b+.55,time)
    h+=x*(follow-.071*linger)
    v+=y*(follow+.16*linger)
    eyeX+=x*(1.68*focus-1.12*follow)
    eyeY+=y*(2.7*focus-1.62*follow)
    brow+=expr*(smooth(a+.05,a+.34,time)-smooth(b-.26,b+.37,time))
  }
  for(const mark of blinks) blink=max(blink,smooth(mark-.068,mark,time)-smooth(mark+.024,mark+.139,time))
  const free=(1-.24*move-.27*run-.29*dash)*(1-.56*abs(steer))
  const glance=smooth(2.33,2.42,time)-smooth(3.65,3.73,time)
  const peek=smooth(8.6,8.7,time)-smooth(9.28,9.4,time)
  const settle=smooth(11.64,11.94,time)-smooth(12.65,13.31,time)
  const offset=.057*(smooth(.46,.53,time)-smooth(1.53,1.61,time))
    -.082*(smooth(6.32,6.41,time)-smooth(7.33,7.41,time))
    +.062*(smooth(17.77,17.86,time)-smooth(18.89,18.97,time))
  // When she stops above the city, let her pick up a point below her
  // eyeline. Vary the direction and strength with each new outlook.
  const high=smooth(34,189,height)*(1-smooth(.02,.8,move))
  let inhale=0
  emotion?.setScalar(0)
  if(high>0) {
    const watch=(t-arrival)%22.8
    const variation=t-watch
    const interest=high*(.72+.28*cos(.91*variation))
    const direction=cos(.487*variation)
    const cue=(a,b,c,d)=>smooth(a,b,watch)-smooth(c,d,watch)
    const up=high*cue(.22,.87,1.42,1.9)
    const side=high*cue(.63,1.3,1.49,1.92)
    const check=high*cue(4.53,4.95,5.25,5.94)
    const set=high*cue(5.38,6.07,6.87,7.31)
    // The pupils return to the horizon first. The chin follows as the
    // chest fills, with the mouth a fraction behind the eyes.
    const down=interest*cue(1.68,1.78,2.19,2.29)
    const track=interest*cue(1.75,2.12,2.27,2.66)
    const turn=interest*direction*cue(1.62,1.86,1.89,2.28)
    inhale=high*(cue(.17,1.01,1.37,2.28)+cue(4.1,5.07,5.08,5.89))+
      .78*interest*cue(2.21,2.84,2.97,3.8)
    h+=.041*high-.147*side-.084*check-.086*turn
    v+=.11*up-.172*check-.101*set-.197*track
    brow+=-.34*high+.33*up+.47*side-.32*check-.27*set+.085*track-.176*turn
    eyeX+=-.59*high*cue(.53,.63,1.52,1.61)+.31*side-.5*turn-.12*down
    eyeY+=.29*high*cue(.16,.25,1.3,1.43)-.18*up-.32*check+.23*set-.925*down+.26*track
    blink+=.275*down*(1-blink)
    emotion?.set(cue(1.98,2.41,2.7,3.32),cue(2.18,2.66,2.91,3.6),cue(3.07,3.77,4.13,4.81))
      .multiplyScalar(interest)
  }
  return {
    inhale,
    yaw:free*(h+.068*glance-.037*peek-.057*settle)+(.18+.083*run)*steer,
    pitch:free*(v-.038*peek+.023*glance-.042*settle),
    eyes:[clamp(free*(eyeX+.085*glance+.116*peek+offset)+.32*steer,-1,1),
          clamp(free*(eyeY-.135*peek)+.05-.05*run+.076*dash,-1,1),blink,free*brow-.165*run-.262*dash]
  }
}

// Rock on the bevel of the heel, then roll off the forefoot. Distances are
// measured from the ankle in the shoe's local coordinates before articulation.
function roll(leg) {
  const a=leg.pitch, b=a-leg.bend
  if(a<0) {
    leg.dz=.096*sin(a)-.050*(1-cos(a))
    leg.sole=.096*cos(a)-.050*sin(a)
  } else {
    leg.dz=.129*(1-cos(a))+.065*sin(a)+.044*(1-cos(b))+.031*sin(b)
    if(.045*sin(b)>.018*cos(b)) leg.dz+=Math.hypot(.045,.018)-.045*cos(b)-.018*sin(b)
    leg.sole=.065*cos(a)+.129*sin(a)+.031*cos(b)+.044*sin(b)
      + max(0,.045*sin(b)-.018*cos(b))
  }
}

function pressure(leg) {
  const a=leg.pitch
  return mix(.04,-.05,smooth(0,-.16,a))+.136*smooth(0,.69,a)
}

// Give the shadow and ink trail the same point of support through contact.
// A centre-of-shoe sample jumps by half a foot when she lands on her toes.
function flyingFoot(joints,key,spot,settle) {
  const foot=joints['foot'+key]
  spot.set(0,-.096,.042).applyQuaternion(foot.q.clone().invert()).applyMatrix4(foot.b.matrixWorld)
  if(!settle) return
  const direction=joint=>Z.clone().applyQuaternion(joint.b.getWorldQuaternion(Q()).multiply(joint.q.clone().invert()))
  const axis=direction(foot)
  const pitch=Math.asin(clamp(-axis.y,-1,1))
  const toe=Math.asin(clamp(-direction(joints['ball'+key]).y,-1,1))
  const shoe={pitch,bend:pitch-toe}
  roll(shoe)
  const plant=V().setFromMatrixPosition(foot.b.matrixWorld)
  plant.addScaledVector(axis.setY(0).normalize(),pressure(shoe)-shoe.dz)
  plant.y-=shoe.sole
  spot.lerp(plant,settle)
}

// Clearances throughout the recovery, from toe-off to the next landing.
// Reflect the controls at either end for zero speed through the ground.
const runLift=[0,.079,.19,.25,.213,.13,.086,.061,.061,.046,0]
const runReach=[0,.026,.046,.053,.067,.073,.066,.046,.003,-.037,0]
const dashLift=[0,.096,.224,.305,.333,.322,.299,.248,.166,.084,0]
const dashReach=[0,.049,.042,.043,.046,.041,.023,.022,-.011,-.031,0]
const walkHeight=[.191,.222,.245,.244,.224,.196,.165,.143,.128,.115,.106]
function path(points,u) {
  const a=u*10, i=min(9,Math.floor(a)), x=a-i
  const y=points[i], z=points[i+1]
  const dy=i ? (z-points[i-1])*.5 : 0, dz=i<9 ? (points[i+2]-y)*.5 : 0
  return mix(y,z,x*x*(3-2*x))+x*(1-x)*((1-x)*dy-x*dz)
}

// The stance is a world-space anchor. At toe-off capture the actual trailing
// foot and velocity, including any change of direction since the heel strike.
// While airborne, the two end tangents match ground speed in the local frame.
function stride(leg,root,cycle,step,init) {
  const {pace,run,dash,span,stanceEnd,steer,cadence}=step
  const {side,anchor}=leg
  const p=fract(cycle+(side<0 ? .5 : 0)), yaw=root.rotation.y
  // Lead the turn with the next shoe. Leave room on the inside of the arc
  // for the planted foot to pass under the hip as the body rotates over it.
  const arc=side*steer
  const x=side*(.059+.063*(1-pace)+clamp((.239-.047*run)*arc+.65*side*(step.cross||0),-.018,.159))
  const angle=side*((.081-.04*run)+clamp(2.46*arc*stanceEnd/cadence,-.414,.567))
  const flat=.409*min(.614*(step.reach??span),.859)-.026*pace-.071*run-.034*dash
  const front=step.grade ? mix(flat,step.front*pace,step.grade) : flat
  const land=mix(.281-.211*(step.up||0),.056,run)*pace-.164*dash
  const point=anchor.clone().sub(root.position).applyAxisAngle(Y,-yaw)
  const impact=!init && p<leg.last
  const rocker=z => (1.12+.14*run+.048*dash)*smooth(.133-.076*run-.089*dash,.547+.145*run+.04*dash,-z)
    +(step.up ? step.up*(.74-.37*run)*smooth(.18,-.22,z) : 0)
  if(init || impact) {
    leg.air=null
    point.set(x,0,front-p*span)
    leg.yaw=yaw+angle
    leg.landing=land
  }
  if(!leg.air) {
    leg.pitch=rocker(point.z)-leg.landing*(1-smooth(0,(.227+.078*dash)*stanceEnd,p))
    leg.lift=0
    // When she slows, the planted foot may already have covered the
    // contact distance before the new, longer stance is over.
    const back=-.56-.019*run-.124*dash+(.237-.151*run)*abs(steer)
    const extended=(p>.2 || run>.42) && point.z<back
    const pivot=!init && abs(steer)>.08 && (side*point.x<-.065 || side*point.x>.28)
    if(p>=stanceEnd || extended || pivot || leg.starting) {
      let off=init ? stanceEnd : leg.starting ? p : min(stanceEnd,p)
      if(!init && !leg.starting) {
        if(extended)off=min(off,p+(point.z-back)/max(.01,span))
        if(!impact)off=pivot ? max(p-.045,leg.last) : max(off,leg.last)
      }
      const startZ=init ? front-stanceEnd*span : point.z+(p-off)*span
      leg.air={
        // The first step leaves a resting shoe. Build up the running
        // arc during the swing instead of starting at full sprint lift.
        off, span, run:leg.starting ? 0 : run, dash, pace, x:init ? x : point.x, z:startZ,
        angle:wrap(leg.yaw-yaw), pitch:rocker(startZ),
        starting:leg.starting,origin:init ? root.position.x+x*cos(yaw)+startZ*sin(yaw) : anchor.x
      }
      leg.starting=false
    }
  }
  let u=0
  if(leg.air) {
    const flight=leg.air
    flight.destination=root.position.x+x*cos(yaw)+(front+(1-p)*span)*sin(yaw)
    u=sat((p-flight.off)/(1-flight.off))
    const f=smooth(0,1,u), free=sin(PI*u), a=mix(flight.run,run,f)
    const effort=mix(flight.dash,dash,f)
    const strength=mix(flight.pace,pace,f), spring=free*free
    const peak=flight.starting ? .21 : (1.12+.14*a+.184*effort)*mix(.31,1,smooth(.133,.432,-flight.z))
    const pitch=mix(flight.pitch,peak*strength,1-sat(1-u/.157)**2)
    leg.pitch=pitch*(1-smooth(.19,.83,u))+.137*a*free-land*smooth(.59,.883,u)
    leg.lift=max(strength,.61)*mix(spring*(.036+.018*cos(TAU*u)),mix(path(runLift,u),path(dashLift,u),effort),a)
    if(step.grade)leg.lift+=spring*step.grade*(.079-.056*a)
    if(flight.starting) leg.lift+=.031*spring
    const reach=strength*mix(spring*(.086-.102*u),mix(path(runReach,u),path(dashReach,u),effort),a)
    const sweep=step.grade ? 1-.73*step.grade*(1-(1-free)**4) : 1
    // A sprinter covers metres in flight. Keep the full ground velocity
    // at release and strike, but fold the extra reach into a quick backward
    // sweep of the shoe instead of pulling the knee straight in mid-air.
    const pull=length=>{
      const extra=max(0,length-2.96)
      return length-extra+extra/(1+3.86*extra*free)
    }
    point.z=mix(flight.z,front,f)+u*(1-u)*(u*pull(span)-(1-u)*pull(flight.span))*(1-flight.off)*sweep+reach
    point.x=mix(flight.x,x,f)+side*spring*(.018+.009*a)
    leg.yaw=yaw+mix(flight.angle,angle,f)+side*.062*free
  }
  leg.bend=min(.557,max(0,leg.pitch*.87))*(1-smooth(.02,.57,u)+smooth(.91,1,u))
  if(u>0&&!leg.air.starting) {
    roll(leg)
    const level=smooth(.27,.57,u)*smooth(.997,.82,u)*(1-run)*pace
    leg.lift=mix(leg.lift,max(.008,path(walkHeight,u)-leg.sole),level)
  }
  anchor.copy(point).applyAxisAngle(Y,yaw).add(root.position)
  anchor.y=0
  leg.recovery=u
  leg.last=p
  return impact
}

// Left/right cycles per second. Keep a brief double support in the fast
// walk. Above a run, most of the extra distance comes from flight time.
function gait(speed,steer) {
  const pace=smooth(0,1.26,speed), run=smooth(walkSpeed,4.29,speed)
  const dash=.54*smooth(3.86,runSpeed,speed)+.46*smooth(runSpeed,topSpeed,speed)
  const extra=(.337-.182*dash)*steer*steer+.298*(1-run)*smooth(.14,.73,abs(steer))
  const cadence=.69+.25*pace+.543*smooth(1.13,walkSpeed,speed)+.086*run+.696*dash+extra
  const span=speed/cadence, contact=.882-.039*run+.079*dash
  return {pace,run,dash,cadence,span,steer,contact,stanceEnd:min(.567,contact/max(.01,span))}
}

// The controller reports the rise per horizontal metre. Keep the feet
// pinned in world XZ while rocking the heel and toe in the roof plane.
function plane(gx,gz,yaw){
  // Some narrow architectural bevels double as walls. Limit ankle
  // articulation there to that of the steepest walkable surfaces.
  const span=1.75/max(1.75,Math.hypot(gx,gz))
  const x=(gx*cos(yaw)-gz*sin(yaw))*span
  const z=(gz*cos(yaw)+gx*sin(yaw))*span
  const tilt=Q().setFromUnitVectors(Y,V(-x,1,-z).normalize())
  return {x,z,tilt,height:0,pitch:Math.atan(z),bank:Math.atan(x)}
}
function incline(grade,yaw,step){
  const slope=plane(grade.x,grade.z,yaw)
  const z=slope.z
  const steep=smooth(0,.8,abs(z))
  const scale=1/(1+1.14*max(0,abs(z)-.77))
  const tempo=1+(1-.72*step.dash)*(.31*steep+.19*(1-scale))
  step.grade=steep
  step.up=z>0 ? steep : 0
  step.cadence*=tempo
  step.span/=tempo
  const back=z<0 ? .076*step.dash : 0
  const walk=1-step.run
  step.front=(z>0 ? .345+.075*walk : .104-back)*scale
  const contact=mix(step.contact,(z>0 ? .48+.187*walk : .455-back+.181*walk)*scale,steep)
  step.stanceEnd=min(.567,contact/max(.01,step.span))
  return slope
}

// On either end of a ramp the leading shoe can be on a different
// surface. Fit the sole to the chord between heel and toe. Contact
// samples are shared with the controller and reused on its next call.
function shoePlane(root,sample,leg,forward,slope,clearance){
  const yaw=root.rotation.y
  const heel=leg.ankle.clone().addScaledVector(forward,-leg.dz)
  heel.y=0
  const anchor=heel.clone().applyAxisAngle(Y,yaw).add(root.position)
  const dir=forward.clone().applyAxisAngle(Y,yaw)
  const grade=slope ? slope.x*forward.x+slope.z*forward.z : 0
  const scale=1/sqrt(1+grade*grade)
  const start=sample(anchor.x-.05*scale*dir.x,anchor.z-.05*scale*dir.z)
  if(!start) return slope
  const h=start.y, stairs=start.stairs
  let x=start.grade?.x??0,z=start.grade?.z??0
  const end=sample(anchor.x+.173*scale*dir.x,anchor.z+.173*scale*dir.z)
  if(!end)return slope
  if(stairs || end.stairs)return tread(root,anchor,dir,leg,clearance)
  const dx=end.grade?.x??0,dz=end.grade?.z??0
  if(!x&&!z&&!dx&&!dz&&!slope)return null
  const rise=(end.y-h)/(.223*scale)
  const a=x*dir.x+z*dir.z, b=dx*dir.x+dz*dir.z
  const along=.5*(a+b)
  // A shoe can already be on the opposite face of a pitched roof.
  // Keep the tighter rejection distance for level ledges and parapets.
  const range=x||z||dx||dz ? .59 : .31
  if(abs(floorAt(heel,slope)+root.position.y-h-.05*scale*rise)>range || abs(rise-along)>1)return slope
  x=.5*(x+dx)+(rise-along)*dir.x
  z=.5*(z+dz)+(rise-along)*dir.z
  const shoe=plane(x,z,yaw)
  shoe.height=h+.05*scale*rise-root.position.y-floorAt(heel,shoe)
  // The chord between heel and toe cuts through a ridge. Lift over
  // the intersection of the two faces, allowing for the toe roll.
  if(a>rise && rise>b) {
    const crest=(rise-b)/(a-b)
    const room=(leg.pitch>0 ? 1-crest : crest)*.58*abs(sin(leg.pitch))
    shoe.height+=.223*scale*max(0,(a-rise)*crest-room)
  }
  // Let the ankle follow the smoother body pitch during recovery.
  if(slope && clearance>.052)shoe.tilt.slerp(slope.tilt,smooth(.052,.21,clearance))
  return shoe
}

// The stair flights use continuous collision, but the visible iron treads
// rise 17 cm every 30 cm. Place the middle of the sole on the nearest pan.
// Keep it level through contact and clear the nosing on the way out.
function tread(root,anchor,dir,leg,clearance){
  const yaw=root.rotation.y
  const middle=anchor.x+.082*dir.x
  const travel=leg.adjust || leg.air
  const phase=travel?.origin!=null && clearance>0 ? leg.recovery : 0
  const planned=phase>0 ? (phase<.5 ? travel.origin : travel.destination)+.082*dir.x : middle
  // Commit to one tread through contact. Aim a little higher on the
  // descent so the knee still has room to bend as the shoe takes weight.
  const pan=(planned-16.75)/.3
  const previous=leg.pan
  const step=previous!=null && abs(previous-pan)<.902 ? previous
    : clamp(Math.round(pan-.21*max(0,dir.x)),0,15)
  leg.pan=!phase || phase>.73 && abs(planned-middle)<.081 ? step : null
  const dx=16.75+.3*step-middle
  const along=step===0 ? min(0,dx) : step===15 ? max(0,dx) : dx
  // A sprint can span several treads. Keep the free ankle on the
  // continuous ramp until it is within reach of the chosen pan.
  const running=smooth(1.5,2.45,travel?.span||0)
  const skip=running*smooth(.005,.108,abs(planned-middle))
  const open=max(smooth(0,.28,phase)*smooth(1,.73,phase),skip)
  // Lift over the front edge before travelling across it. Complete the
  // horizontal placement a few frames before taking the weight again.
  // A shoe turned along the tread can stay wider in a side-on stance.
  const room=.075*(1-smooth(.12,.56,abs(dir.x)))
  const shift=(along-clamp(along,-room,room))*(1-open*open)
  const ramp=smooth(16.4,16.85,middle)*smooth(21.6,21.15,middle)
  const height=-clamp((anchor.x-16.75)/.3,0,15)*.17
  const lift=open*(2-open)
  const legY=mix(-.17*step,height+(.16+.12*(1-lift))*ramp,lift)-root.position.y
  // Flatten the sole before the downhill strike. The free shoe can
  // still be high above the nosing when it starts to turn over.
  const tilt=lift*ramp*(1-running*max(0,dir.x)*smooth(.865,1,phase))
  const slope=plane(-tilt*.17/.3,0,yaw)
  slope.shift=V(shift*cos(yaw),0,shift*sin(yaw))
  slope.height=legY+.17/.3*tilt*(anchor.x+shift-root.position.x)
  return slope
}

function floorAt(p,slope){
  return slope ? p.x*slope.x+p.z*slope.z : 0
}

function onRoof(slope,leg,forward,clearance,spot,center,off){
  const {x,z,tilt}=slope
  const base=leg.ankle
  spot.copy(base).addScaledVector(forward,-leg.dz)
  if(slope.shift)spot.add(slope.shift)
  spot.y=spot.x*x+spot.z*z+clearance+slope.height
  forward.applyQuaternion(tilt)
  base.set(0,leg.sole,0).applyQuaternion(tilt).addScaledVector(forward,leg.dz).add(spot)
  // The upslope shoe is already higher. Compress the recovery arc as
  // it comes past the hip, keeping the heel clear throughout the stride.
  const excessLift=base.y-.427-.125*smooth(.14,.37,abs(base.z-center.z))
  const lower=min(.84*clearance,max(0,excessLift)+.016*sat(1-abs(excessLift)/.064)**2)
  base.y-=lower
  spot.y-=lower
  // A turn can leave the supporting shoe a long way down the slope.
  // Slide it toward the hip only as far as necessary to keep the knee
  // bent. Constrain the slide to the surface so the sole stays flush.
  const dx=center.x+off.x-base.x, dz=center.z+off.z-base.z
  const dy=dx*x+dz*z
  const h=min(slope.shift ? .589 : .751,center.y)+off.y-base.y
  const r=leg.reach-.011
  const gap=dx*dx+dz*dz
  const excess=gap+h*h-r*r
  if(excess>0 && gap>.000001){
    const dot=gap+h*dy
    const q=gap+dy*dy
    const f=sat((dot-sqrt(max(0,dot*dot-q*excess)))/q)
    const slide=V(dx,dy,dz)
    base.addScaledVector(slide,f)
    spot.addScaledVector(slide,f)
  }
  const a=center.x+off.x-base.x, b=center.z+off.z-base.z
  const reach=base.y-off.y+sqrt(max(0,r*r-a*a-b*b))
  center.y=min(center.y,reach)-.004*sat(1-abs(center.y-reach)/.016)**2
}

// The capsule reaches a low step about a third of a metre before the hips.
// Spend that gap lifting the free foot onto the lip, keeping the other
// sole down on the previous floor until she can push off the toe.
function stepUp(root,legs,rise,start) {
  const yaw=root.rotation.y, along=V(sin(yaw),0,cos(yaw))
  const origin=root.position.dot(along)
  const ahead=leg=>leg.anchor.dot(along)-origin
  let [leg,back]=legs[0].last>=.5 ? legs : [legs[1],legs[0]]
  // If a shoe has just touched down against the riser, lift it first.
  if(ahead(back)>.097)[leg,back]=[back,leg]
  const {side,last,pitch,bend,lift}=leg
  const from=leg.anchor.clone(), angle=leg.yaw
  const plant=.434, reach=plant-ahead(leg)
  const target=V(side*.101,0,plant).applyAxisAngle(Y,yaw).add(root.position)
  target.y=0
  const span=.24
  const carry=leg.air ? .77*sin(PI*leg.recovery)*smooth(.65,.8,reach) : 0
  const close=1-smooth(.41,.76,reach)
  const toe=back.pitch, curl=back.bend
  // On a long step the trailing toe must also lift. Gather it under
  // the knee while the leading shoe comes over the lip.
  const gather=max(0,-ahead(back)-.112)
  const trailing=smooth(0,.24,gather)
  let phase=0, advance=0
  return {
    lead:side, touchdown:start+span,
    update(dt,speed) {
      // Phase one is toe contact. Return the normal stride at its heel
      // strike phase while the pelvis rises over that bent knee.
      this.crossing=phase<1
      phase+=dt*max(1,speed/1.67)/span
      this.touch=this.crossing && phase>=1
      this.cycle=fract((side<0 ? .5 : 0)+mix(last<.5 ? last+1 : last,1,sat(phase)))
      this.lower=rise*(1-smooth(.53,1.97,phase))
      this.lean=.63*rise*smooth(0,.86,phase)*(1-smooth(.91,1.9,phase))
      return phase<1.97
    },
    place(foot) {
      if(this.crossing){
        foot.last=foot===leg ? 0 : .5
        foot.air=null
        foot.starting=false
        foot.landing=foot.lift=0
      }
      if(foot===leg) {
        // Point the toe through the lift, then lower the heel under load.
        const high=smooth(0,.53,phase)
        const heel=mix(pitch,.97-.11*close,high)*(1-smooth(.65,1.86,phase))
        if(this.crossing || heel>foot.pitch) {
          foot.pitch=heel
          foot.bend=min(mix(bend,.45,high),max(0,foot.pitch*.87))
        }
        if(!this.crossing)return 0
        // Preserve momentum from mid-swing. A shoe already close to
        // the lip has to come back a little before it can clear it.
        const follow=carry*phase*(1-smooth(0,.48,phase))
        const swing=smooth(.49*close,1,phase)+follow
        const tuck=max(0,.343-reach)*smooth(0,.38,phase)*(1-swing)
        foot.anchor.lerpVectors(from,target,swing).addScaledVector(along,-tuck)
        foot.yaw=angle+wrap(yaw+side*.085-angle)*swing
        foot.lift=lift*(1-high)+.027*sin(PI*sat(phase))**2
        return rise*(1-smooth(0,.647,phase))
      }
      // Hold the recovering shoe just shy of the riser until it clears.
      const tuck=clamp(ahead(foot)-.102,0,.098)*(1-smooth(1.58,foot.air ? 1.97 : 1.8,phase))
      const recovery=gather*smooth(.05,.97,phase)
      foot.anchor.addScaledVector(along,recovery-advance-tuck)
      advance=recovery
      const push=smooth(.19,1,phase)
      const heel=mix(toe,.97,push)*(1-smooth(1.31,1.64,phase))
      if(this.crossing || heel>foot.pitch) {
        foot.pitch=heel
        foot.bend=min(mix(curl,.557,push),max(0,.87*heel))
      }
      foot.lift+=.028*trailing*smooth(.07,.53,phase)*smooth(1.6,.97,phase)
      return max(0,rise*(1-smooth(.973,1.73,phase))-tuck)
    }
  }
}

function stance(side,lead) {
  return {target:V(side*.128,0,side*lead*.085-.064),yaw:side*(side===lead ? .111 : .272)}
}

function ankle(leg,base,lead,slide,sink,prior,carry) {
  // If she arrives faster than her running pace, brake on an extended
  // heel with the other leg folded back onto the ball of the shoe.
  if(slide>0) {
    const front=leg.side===lead
    base.x=mix(base.x,leg.side*(front ? .137 : .182),slide)
    base.z=mix(base.z,front ? .364 : -.461,slide)
    leg.pitch=mix(leg.pitch,front ? -.092 : .63,slide)
    leg.bend=mix(leg.bend,front ? 0 : .46,slide)
    leg.heading=mix(leg.heading,leg.side*(front ? .28 : .51),slide)
  }
  let clearance=leg.lift*(1-.36*sink)*(1-slide)
  if(prior && carry) {
    base.x=mix(base.x,prior.x,carry)
    base.z=mix(base.z,prior.z,carry)
    leg.heading=mix(leg.heading,prior.heading,carry)
    leg.pitch=mix(leg.pitch,prior.pitch,carry)
    leg.bend=mix(leg.bend,prior.bend,carry)
    clearance=mix(clearance,prior.lift,carry)
  }
  leg.bend=min(leg.bend,max(0,leg.pitch))
  roll(leg)
  const forward=V(sin(leg.heading),0,cos(leg.heading))
  base.x+=sin(leg.heading)*leg.dz
  base.z+=cos(leg.heading)*leg.dz
  base.y=leg.sole+clearance
  return {forward,clearance}
}

function kneeAxis(leg,move,sink,steer) {
  const direction=clamp(leg.side*leg.heading,-.218,.662)
  return leg.side*(direction*.77+.048+.127*(1-move)+(.128*move-.086)*sink)-.073*steer
}

// Predict the very same contact in flight without modifying the real anchors.
function touchdown(side,speed,lead) {
  const frame={position:V(),rotation:{y:0}}
  const step=gait(clamp(speed,0,topSpeed),0)
  const {target,yaw}=stance(side,lead)
  const leg={side,anchor:target,yaw,lift:0,pitch:0,bend:0}
  if(speed>.135) stride(leg,frame,lead<0 ? .5 : 0,step,true)
  leg.heading=leg.yaw
  ankle(leg,target,lead,brakeWeight(speed),.286)
  return {end:target,heading:leg.heading,pitch:leg.pitch,bend:leg.bend,knee:kneeAxis(leg,step.pace,.286,0)}
}

// Use the last grounded pose, including all the shortening and banking from
// steering. During a running flight the lower shoe is usually the one about
// to take the load. When both are down, favour the one behind the pelvis.
function supportLeg(legs,feet) {
  const diff=feet[0].y-feet[1].y
  const lead=legs[0].ankle.z-legs[1].ankle.z
  // Between sprint contacts the trailing leg has already pushed off. Let it
  // finish the extension instead of switching legs during the bound.
  if(min(feet[0].y,feet[1].y)>.016 && abs(lead)>.29 && abs(diff)<.302) return lead<0 ? 1 : -1
  if(abs(diff)>.014) return diff<0 ? 1 : -1
  return abs(lead)>.14 ? (lead<0 ? 1 : -1) : 0
}

// The motor takes off on the input tick. Resist the first part of that
// impulse through the hips, finishing the push on the toe as the arms rise.
function pushOff(rig,beat,origin,root,duration,coil,yaw) {
  const {joints,legs}=rig
  const side=beat.foot
  const leg=legs[side>0 ? 0 : 1]
  const {ankle,pitch,bend,heading}=leg
  const start=ankle.clone(), floor=origin.clone()
  const sole={pitch,bend}
  roll(sole)
  const base=V(sin(heading),0,cos(heading))
  const pivot=start.addScaledVector(base,-sole.dz)
  const hip=joints.hip
  const key=side>0 ? '_l' : '_r'
  const bones=['upperleg','lowerleg','foot','ball'].map(name=>joints[name+key].b)
  const depth=clamp(.113-.043*beat.rush-.025*beat.chain+.008*beat.variation,.068,.114)*
    smooth(.51,.787,hip.b.position.y)
  const load=1-smooth(.09,.36,ankle.y-sole.sole)
  return elapsed=>{
    const t=elapsed/duration
    const press=smooth(0,.029,elapsed)*(1-smooth(.029,min(.108,duration),elapsed))
    const twist=coil ? clamp(wrap(yaw-root.rotation.y),-.6,.6)*smooth(.071,.03,elapsed) : 0
    const knee=side*.08+.72*heading+.48*coil*twist
    const travel=root.position.clone().sub(floor).applyAxisAngle(Y,-root.rotation.y)
    const power=smooth(0,.063,elapsed)
    // A teleport or a preview with no vertical movement has no impulse.
    const rise=max(0,travel.y)
    const force=smooth(0,.10,rise)
    if(!force) return
    hip.b.position.y-=depth*press*force*(1-coil)
    hip.b.position.x+=side*.026*press*force*(1-coil)
    hip.b.position.z-=.027*press*force*(1-coil)
    // Already crouched: spring up through the planted toe. The hips lag
    // the impulse briefly while the motor moves at full speed.
    if(coil)hip.b.position.addScaledVector(travel,-coil*.66*smooth(.105,.011,elapsed))
    const step=force*load*(1-.52*beat.rush)*smooth(0,.035,elapsed)*(1-smooth(.018,.076,elapsed))
    const strength=coil ? mix(step,force*load*smooth(.133,.046,elapsed),coil) : step
    if(!strength) return
    const copy=bones.map(b=>b.quaternion.clone())
    const toe=bones[3].position.clone()
    const extension=mix(pitch,max(.84,pitch),power)
    const curl=mix(bend,.41,power)*(1-smooth(.3,.72,t))
    sole.pitch=extension
    sole.bend=curl
    roll(sole)
    const end=pivot.clone().addScaledVector(base,sole.dz)
    end.z-=clamp(.74*travel.z,-.17,.32)
    end.x-=clamp(.34*travel.x,-.039,.039)
    end.y=sole.sole-min(.21,rise)
    if(coil) {
      const plant=pivot.clone().addScaledVector(base,sole.dz)
      plant.y=sole.sole
      end.lerp(plant.applyAxisAngle(Y,twist).sub(travel),coil)
    }
    hip.goal.copy(hip.b.quaternion)
    const frame=hip.goal.clone().multiply(hip.q.clone().invert())
    const socket=leg.socket.clone().applyQuaternion(frame).add(hip.b.position)
    // Limit how fast a loaded knee can straighten as the toe peels off.
    const slack=coil ? .185*coil*smooth(.073,.005,elapsed) : 0
    end.sub(socket).clampLength(.27,leg.reach-.006-slack).add(socket)
    leg.solve(socket,end,heading+coil*twist,extension,curl,knee)
    bones.forEach((b,i)=>b.quaternion.slerp(copy[i],1-strength))
    bones[3].position.lerp(toe,1-strength)
  }
}

// A curb, a running jump and a drop from a high roof have different amounts
// of follow-through. Faster repeat jumps spring out of compression earlier.
function contact(action,beat,speed) {
  const brake=brakeWeight(speed)
  const shock=smooth(1.7,18.2,action.impact??7)
  const force=max(.081+.919*shock,.93*brake)
  const turn=beat.style===3, tuck=beat.style===2
  const time=.066+.051*force-.006*beat.chain
  const recover=.239+.106*force-.013*beat.chain
  const folded=shock*(1-.78*smooth(1,7,speed))
  return {brake,force,time,recover,folded,
    depth:folded*((tuck ? .12 : .071)+.033*beat.variation),
    twist:(turn ? .402 : .207)+.104*beat.variation,
    tilt:(turn ? .168 : .083)+.048*beat.variation,
    style:beat.style,variation:beat.variation}
}

function arm({joints,pose},leg,body) {
  const {t,phase,move,run,dash,chest,breath,steer,settle,catchArm:brace,lead}=body
  const {side,knee}=leg
  const key=side>0 ? '_l' : '_r'
  const drive=-side*cos(phase-.105+.405*run+.57*dash+.035*side*run)
  const clock=t%22.8
  const flexion=side>0 ? smooth(1.64,2.46,clock)-smooth(2.73,4.08,clock)
    : smooth(11.37,12.01,clock)-smooth(12.43,13.64,clock)
  const drift=.027*sin(t*1.94+side)+.022*sin(.83*t)-.052*settle-.04*flexion
  const swing=mix(-.176+side*.061+drift,-.211+.438*drive+.028*side,move)
  const lift=mix(swing,-.089+.118*dash+(.789+.331*dash)*drive+.029*side,run)
  const bend=mix(.325+.094*side+.029*breath+.174*flexion,.388+.163*drive,move)
  const flex=mix(bend,1.633+.155*drive+.073*side*sin(phase-.53)+dash*(.22*drive-.136),run)
  const back=run*smooth(.55,-.78,drive)
  const wide=smooth(.166,.269,side*(knee.x-joints.hip.b.position.x))
  const out=.317+.012*side+.102*move-.124*run+.051*dash+.077*run*(1-drive*drive)
    +.102*back-.062*steer*side+.065*abs(steer)+.115*wide
  const clavicle=chest.clone().multiply(aim(0,-side*(.048+.037*move*drive),side*(breath*.019-.038+.055*run)))
  let braceUpper,braceFore,braceWrist
  if(brace>0) {
    // Retain some of the flight silhouette as the arms absorb the impact.
    // The low hand goes opposite the lead foot, keeping clear of the knee.
    const front=side!==lead
    const {style,folded,variation}=body.landing
    const open=style===4, turn=style===3, stride=style===1, tuck=style===2
    const sweep=variation-.5
    const balance=(turn ? .94 : open ? 1.11 : tuck ? .38 : .62)+.18*sweep
    const arc=(stride ? 1.38 : turn ? 1.61 : tuck ? .57 : .978)+.32*sweep
    const down=min(1,.79*folded+(tuck ? .33 : 0))
    const width=(open ? 1.023 : .58)+.18*sweep
    const drive=(stride ? .55 : turn ? .31 : .23)-.12*down
    braceUpper=front ? [drive,width,turn ? .48 : .14] : [-arc,balance,.067]
    braceFore=front ? [drive+.26-.56*down,open ? .87 : .17,.37] : [-arc-.17+.27*down,.47*balance,.085]
    braceWrist=front ? [drive+.12-.49*down,open ? .51 : .11,.59] : [-arc+.09,.32*balance,.35]
  }
  // Blend the signed shoulder arcs so a backswing always recovers through
  // the side of the body, even when a long reach is over 180 degrees away.
  const frame=brace ? chest.clone().slerp(Q(),brace) : chest
  function pointArm(fwd,spread,cross,goal) {
    if(goal) {
      fwd=mix(fwd,goal[0],brace)
      spread=mix(spread,goal[1],brace)+.179*brace
      cross=mix(cross,goal[2],brace)
    }
    return frame.clone().multiply(aim(-fwd,-side*cross,side*(spread-PI*.25)))
  }
  const cross=.17+.068*move+.063*run
  const upper=pointArm(lift,out,cross-.138*run+.174*back,braceUpper)
  const release=.58*run*(1-run)+.81*brace*(1-brace)+.11*abs(steer)+.145*wide+.115*move*(1-drive*drive)
  const fore=pointArm(lift+flex-.436,.183+.012*side-.045*run+.144*back+release,cross-.218*back,braceFore)
  const lag=-.03+.055*side*move*sin(phase-.62)+.026*sin(t*1.81)-.048*(1-move)*flexion
  // The wrist stays in line with the forearm (spread/cross near the
  // forearm's own): angled further in, the fist clipped into the
  // thigh and half-vanished into the sleeve cuff at idle.
  const wrist=pointArm(lift+flex+lag-.436,.175+.054*side*move*sin(phase),cross+.02-.132*back,braceWrist)
  const open=body.beam ? reach(body.beam,body,side,drive,clavicle,upper,fore,wrist) :
    body.ready ? sweep(body.ready,side,chest,clavicle,upper,fore,wrist) : 0
  pose('shoulder'+key,clavicle)
  pose('upperarm'+key,upper)
  pose('lowerarm'+key,fore)
  pose('hand'+key,wrist)
  let i=0
  for(const digit of ['index','middle','ring','pinky','thumb']) {
    const curl=.031*sin(1.62*t+side-.4*i)+.046*sin(.787*t+i*.56)+.048*move*drive
    // Relaxed cascade, curling more toward the pinky: straighter than
    // this the fingers merge into one long claw at idle, especially
    // edge-on in a glove whose fingers are painted a contrast colour.
    const loose=[.15,.23,.27,.33,.09][i]
    const closing=[.82,.91,.93,.96,.256][i]
    const gather=(1-move)*flexion*(.128+.084*sin(.51*i))
    const grip=run*(.91-.24*dash*smooth(.48,-.82,drive))
    const curlAmount=mix(mix(loose,closing,grip)+curl+gather,.045+.04*i,brace)
    const amount=mix(curlAmount,.037+.043*i+curl,open)
    // A slight base-joint spread keeps the digits reading as separate
    // fingers at rest; it closes up as the hand grips or braces, and
    // the balance reach (open) spreads them fully.
    const spread=max(open,(1-grip)*(1-brace)*.55)
    for(let k=1;k<=3;k++) {
      const {b,local}=joints[digit+'_0'+k+key]
      b.quaternion.copy(local).multiply(turn(Z,amount*[0,.52,1.15,.639][k]))
      if(k===1)b.quaternion.multiply(turn(Y,spread*[-.086,-.022,.049,.134,.068][i]))
    }
    i++
  }
}

export function movement({table,root,uniforms,feet,eyes}) {
  const rig=skeleton(table)
  const {joints,legs,pose}=rig
  table.rig=rig
  const perform=repertoire()
  const fly=acrobat({rig,root,table,uniforms,feet})
  const prepare=windup()
  const balance=tightrope(root)
  let beam,hop,ready,curb,frame=root,stepHeight=0
  const previousRoot=V(), grade=V(), level=V()
  let airborne=false,mode,lead=1,impact,blend,touchPose
  // On the way up, retain the last complete pose. On return the soles must
  // take the impact immediately and only the upper body continues through it.
  const upperBones=table.bones.filter(b=>!/(root|hip|leg|foot|ball)/.test(b.name))
  function transition(t,entering,duration,launch,coil) {
    const bones=entering ? table.bones : upperBones
    // Drive the elbow past the waist first. The forearm follows and
    // the trailing palm hangs back through extension.
    const key=launch?.foot>0 ? '_l' : '_r'
    const snapshot=bones.map(b=>{
      const drive=!coil ? 0 : b.name==='upperarm'+key ? 1.58 : b.name==='lowerarm'+key ? .83 : 0
      return [b,b.quaternion.clone(),b.position.clone(),drive*coil]
    })
    const look=uniforms.look.value.clone(), motion=uniforms.motion.value.clone()
    const push=launch ? pushOff(rig,launch,previousRoot,root,duration,coil,previousYaw) : null
    let previous=1
    return now=>{
      const u=sat((now-t)/duration)
      const remaining=1-mix(smooth(0,1,u),u,entering ? .16 : .43)
      if(!remaining) return false
      const weight=remaining/previous
      previous=remaining
      for(const [bone,q,p,drive] of snapshot) {
        bone.quaternion.slerp(q,drive ? weight**(1+drive) : weight)
        bone.position.lerp(p,weight)
        q.copy(bone.quaternion)
        p.copy(bone.position)
      }
      uniforms.look.value.lerp(look,weight)
      uniforms.motion.value.lerp(motion,weight)
      look.copy(uniforms.look.value)
      motion.copy(uniforms.motion.value)
      push?.(now-t)
      return true
    }
  }
  let previousYaw,previousSpeed,strideSpeed,cycle=0,move=0,run=0,dash=0,steer=0,lean=0,lastMove=0
  // A roll or a three-point landing replaces the whole figure for a moment.
  // Keep the stride running underneath, so the shoes are in step when the
  // figure is handed back.
  const whole=table.bones.map(b=>({b,q:Q(),p:V()}))
  let stunt=null,stuntAge=0,stuntSide=1,stuntTravel=0,stuntDepth=0,skid=0,rolled=false,paced=false
  let struck=0,struckAt=-Infinity
  const stageLook=new T.Vector4(),stageMotion=new T.Vector4()
  function threePoint(weight,rise) {
    if(weight>=1) return fly.threePoint(stuntAge,stuntSide,stuntDepth,rise)
    for(let i=0;i<whole.length;i++) {
      const {b,q,p}=whole[i]
      q.copy(b.quaternion)
      p.copy(b.position)
    }
    stageLook.copy(uniforms.look.value)
    stageMotion.copy(uniforms.motion.value)
    fly.threePoint(stuntAge,stuntSide,stuntDepth,rise)
    for(let i=0;i<whole.length;i++) {
      const {b,q,p}=whole[i]
      b.quaternion.slerp(q,1-weight)
      b.position.lerp(p,1-weight)
    }
    uniforms.look.value.lerp(stageLook,1-weight)
    uniforms.motion.value.lerp(stageMotion,1-weight)
  }
  let traveling=false,stopSide=1,brace=0,arrival=0
  function park(leg) {
    const {target,yaw}=beam ? perch(beam,leg.side,stopSide) : stance(leg.side,stopSide)
    target.applyAxisAngle(Y,root.rotation.y).add(frame.position)
    target.y=0
    return {target,yaw:root.rotation.y+yaw}
  }
  function rest(leg,t,init) {
    if(init) {
      const {target,yaw}=park(leg)
      leg.anchor.copy(target)
      Object.assign(leg,{yaw,lift:0,bend:0,pitch:0,adjust:null,air:null,recovery:0})
      return
    }
    const adj=leg.adjust
    if(!adj && abs(wrap(leg.yaw-root.rotation.y))>.62) {
      const {target,yaw}=park(leg)
      leg.adjust={target,yaw,start:t+(leg.side<0 ? .18 : 0)}
    }
    if(!adj) return
    if(t<adj.start) {
      if(adj.catch)leg.lift=adj.catch.lift*(1-smooth(0,.107,t-adj.catch.at))
      return
    }
    const {start,target,yaw}=adj
    if(!adj.old) Object.assign(adj,{old:leg.anchor.clone(),angle:leg.yaw,y:leg.lift,b:leg.bend,p:leg.pitch,
      origin:leg.anchor.x,destination:target.x})
    const u=sat((t-start)/.256), f=smooth(0,1,u)
    leg.recovery=u
    leg.anchor.lerpVectors(adj.old,target,f)
    leg.yaw=adj.angle+wrap(yaw-adj.angle)*f
    leg.lift=adj.y*(1-f)+.048*sin(PI*u)**2*sat(leg.anchor.distanceTo(target)*15+.24)
    leg.pitch=adj.p*(1-f)
    leg.bend=adj.b*(1-f)
    if(u===1) {
      if(adj.sound) feet.contact=leg.side
      leg.adjust=null
    }
  }
  // The acrobat's whole-body turn, for the first-person camera.
  update.bodyTurn=fly.bodyTurn
  // Re-read the rig's eyes from the final drawn pose. update()
  // sets `eyes` mid-pose; the overlay, pose hold and wall
  // bounds then move the head again, so a camera locked to the
  // mid-pose eyes sat behind the drawn body at swing speed --
  // the body going ahead of the cam (Nathan 2026-12-26). The
  // player calls this last, after every pose layer.
  const eyeTmp=V()
  update.refreshEyes=()=>{
    root.updateMatrixWorld(true)
    eyeTmp.set(0,.107,.096).applyQuaternion(joints.head.q.clone().invert()).applyMatrix4(joints.head.b.matrixWorld)
    // A pose layer can leave the head matrix non-finite for a
    // tick (seen in swing captures): keep the last finite eyes
    // rather than handing the camera a NaN to fall back from.
    if(Number.isFinite(eyeTmp.x+eyeTmp.y+eyeTmp.z))eyes.copy(eyeTmp)
  }
  return update
  function update(t,dt,travelSpeed,reset=false,action) {
    const next=action?.mode??'ground'
    feet.act=null
    const inAir=next!=='ground' && next!=='land'
    const landing=next==='land'
    const begin=reset || previousYaw===undefined
    const touch=landing && (mode!==next || begin)
    const age=action?.age??0
    const takeoff=!begin && !airborne && traveling ? supportLeg(legs,feet) : 0
    const beat=rig.beat=perform(t,dt,travelSpeed,begin,action,takeoff)
    if(touch) {
      impact=contact(action,beat,travelSpeed)
      // How hard she came down, and when: a jump straight out of it rebounds.
      struck=smooth(20,36,action.impact??0)
      struckAt=t
    }
    // Hand the figure back from a finished roll through a short blend.
    if(stunt && (begin || inAir || stunt==='roll' && stuntAge<0)) {
      if(!begin && !inAir) blend=transition(t-dt,true,.19,null,0)
      stunt=feet.stunt=null
    }
    // One slide the motor rolls out is one roll, however long it lasts.
    const sliding=!inAir && action?.move==='roll'
    if(begin || !sliding) rolled=false
    if(touch && !begin && !beam) {
      const kind=sliding ? 'roll' : landingOf(action.impact??0,travelSpeed)
      if(kind==='roll' || kind==='three') {
        stunt=feet.stunt=kind
        stuntAge=stuntTravel=0
        stuntDepth=smooth(30,58,action.impact??0)
        paced=false
      }
    } else if(!stunt && sliding && !rolled && !begin) {
      stunt=feet.stunt='roll'
      stuntAge=stuntTravel=stuntDepth=0
      stuntSide=stopSide
      paced=false
      blend=transition(t-dt,true,.1,null,0)
    }
    if(sliding && stunt==='roll') rolled=paced=true
    if(begin) blend=hop=null
    else if(airborne!==inAir || touch) {
      const launch=next==='jump' ? beat : null
      if(launch && beam) {
        hop=leaveCable(beam,previousRoot,previousYaw)
        joints.hip.b.position.sub(beam.offset)
      }
      const pushTime=beat.chain ? .186 : beat.origin==='bound' ? .113 : beat.origin==='run' ? .119 : .125
      const coil=launch && !traveling && ready ? smooth(0,.878,ready.press) : 0
      // Thrown back up within a moment of a hard landing, she folds to the
      // roof first and uncoils from it: see spring() in acrobat.js.
      const rebound=launch && mode==='land' && !begin ? struck*(1-smooth(.12,.3,t-struckAt)) : 0
      rig.rebound=launch ? rebound : 0
      const span=launch ? mix(mix(pushTime,.143,coil),.05,rebound) : next==='swing' ? .121 : landing ? .157-.042*impact.force : .169
      // A narrow ledge can register for one tick as the dive crosses it.
      // Carry the whole pose through contact if neither sole is in reach.
      const gap=touch && airborne && beat.origin==='release' ? min(feet[0].y,feet[1].y)-previousRoot.y : 0
      const catchUp=gap>.14
      // A roll or a three-point landing is drawn whole on the tick of the
      // impact: that is the frame the picture holds.
      blend=transition(t-dt,inAir||catchUp||!!stunt,catchUp ? .096+.126*smooth(.2,1.6,gap) : stunt ? .012 : span,launch,coil)
    }
    if(touch) {
      const along=V(sin(root.rotation.y),0,cos(root.rotation.y))
      const separation=begin ? 0 : feet[0].dot(along)-feet[1].dot(along)
      // A ledge can interrupt a swing before she has time to set up for
      // landing. If the other leg is already out in front, land on it.
      lead=beat.count && abs(separation)<.24 ? beat.touch : separation>=0 ? 1 : -1
      stuntSide=lead
      const pelvis=joints.hip
      // A very short hop can resolve in a single physics tick. Recover from
      // the existing stride in this case, without snapping to a wider stance.
      touchPose=!begin ? {
        position:pelvis.b.position.clone(),
        rotation:pelvis.b.quaternion.clone().multiply(pelvis.q.clone().invert()),
        stance:airborne ? null : legs.map(({ankle,heading,pitch,bend,dz,lift})=>({
          heading,pitch,bend,lift,x:ankle.x-sin(heading)*dz,z:ankle.z-cos(heading)*dz
        }))
      } : null
    }
    mode=next
    // A fast stop the motor calls for rides the same braking legs as a
    // landing that arrives too quickly, for as long as the motor holds it.
    const braking=!inAir && action?.move==='skid' ? 1 : 0
    skid=begin ? braking : damp(skid,braking,braking>skid ? 26 : 9,dt)
    if(skid<.002) skid=0
    const slide=max(landing ? impact.brake*(1-smooth(.058,.331,age)) : 0,skid)
    const sink=max(landing ? impact.force*(.27+.73*smooth(0,impact.time,age))*
      (1-smooth(impact.time,impact.recover,age)) : 0,.56*skid)
    const catchArm=landing ? impact.force*(.58+.42*smooth(0,impact.time+.009,age))*
      (1-smooth(impact.time+.025,min(.35,impact.recover+.033),age)) : 0
    const speed=inAir ? 0 : clamp(travelSpeed,0,topSpeed)
    const init=begin || airborne || inAir || touch
    const yaw=root.rotation.y
    root.updateWorldMatrix(true,false)
    beam=balance(action,dt,begin,inAir,touch)
    frame=beam || root
    const worldTurn=init||!dt ? 0 : wrap(yaw-previousYaw)/dt
    const pivot=traveling && abs(worldTurn)>1.8
    const active=speed>.135 || pivot
    const halted=!init && previousSpeed-speed>3.6
    const drift=root.position.clone().sub(previousRoot)
    // Use the short recovery blend if she turns back off the lip.
    if(curb && !init && !landing && drift.y<-.001) {
      for(const leg of legs) {
        const {ankle,heading,pitch,bend,dz}=leg
        leg.resume={t,heading,pitch,bend,lift:max(0,ankle.y-leg.sole-drift.y),
          x:ankle.x-sin(heading)*dz,z:ankle.z-cos(heading)*dz}
      }
    }
    const levelGround=!init && !landing && !beam && !action?.sample && !action?.grade && !action?.support
    // The controller can rise or fall a whole curb on one tick. At a walk
    // lead with the free shoe. At speed let the run carry across it.
    const rise=levelGround && !curb && traveling && active && action?.mode==='ground' &&
      abs(drift.y)>.035 && abs(drift.y)<.56 ? drift.y : 0
    if(!levelGround || drift.y<-.001)curb=null
    else if(!stepHeight && rise>.075 && max(previousSpeed,speed)<walkSpeed+.13 && grade.lengthSq()<=.000004)
      curb=stepUp(root,legs,rise,t-dt)
    if(curb && !curb.update(dt,speed))curb=null
    if(!levelGround || curb)stepHeight=0
    else if(rise || stepHeight) {
      if(rise)for(let i=0;i<legs.length;i++)
        legs[i].stand=legs[i].air ? 0 : root.position.y-feet[i].y
      stepHeight=clamp(stepHeight+rise,-.39,.39)
      stepHeight=damp(stepHeight,0,stepHeight>0 ? 9 : 12,dt)
      if(abs(stepHeight)<.001)stepHeight=0
    }
    // On a sharp cut her shoulders face the new direction before her
    // momentum turns. Land across that line and release the toe sooner.
    const lateral=init || !active || action?.support ? 0 :
      clamp((drift.x*cos(yaw)-drift.z*sin(yaw))/max(.038,dt*speed),-.75,.75)
    previousRoot.copy(root.position)
    if(!init && travelSpeed>speed) drift.multiplyScalar(1-speed/travelSpeed)
    else drift.setScalar(0)
    // A plant on a moving train is fixed in the train's frame.
    if(!init && action?.support) drift.addScaledVector(action.support,dt)
    drift.y=0
    if(drift.lengthSq()>0) for(const leg of legs) {
      leg.anchor.add(drift)
      if(leg.adjust) {
        leg.adjust.target.add(drift)
        leg.adjust.old?.add(drift)
      }
    }
    steer=init ? 0 : damp(steer,clamp(worldTurn/5,-1,1),11,dt)
    // Let a shoe already sweeping forward finish its reach under braking.
    // Use the actual speed for the ground-relative release and landing.
    const drive=max(speed,.614*abs(steer))
    strideSpeed=init || !active || halted ? drive : max(drive,damp(strideSpeed,drive,12,dt))
    const step=gait(strideSpeed,steer)
    let ground=!inAir && action?.grade || level
    // The capsule can touch a flat landing before the hips leave
    // the pitch. Sample below the hips while crossing that seam.
    let riseAtHip=0
    if(!inAir && !beam && action?.sample) {
      const under=action.sample(root.position.x,root.position.z)
      if(under && !under.stairs && (under.grade || action.grade) && abs(under.y-root.position.y)<.46) {
        riseAtHip=under.y-root.position.y
        if(under.grade)ground=under.grade
      }
    }
    // Begin shortening the stride as the leading foot reaches the stairs.
    if(!inAir && ground===level && action?.sample && active){
      const ahead=action.sample(root.position.x+.42*sin(yaw),root.position.z+.42*cos(yaw))
      if(ahead?.stairs && ahead.grade)ground=ahead.grade
    }
    if(init)grade.copy(ground)
    else grade.lerp(ground,1-Math.exp(-dt*14))
    const slope=grade.lengthSq()>.000004 ? incline(grade,yaw,step) : null
    const {pace,cadence}=step
    step.cross=step.run*lateral
    const turn=max(abs(step.cross),.044*abs(worldTurn))
    const cut=smooth(.05,.49,max(turn,abs(steer)))
    step.stanceEnd*=1-.54*step.run*smooth(.145,.607,turn)
    if(stepHeight>0)step.stanceEnd*=1-.7*smooth(.038,.238,stepHeight)
    step.reach=step.span
    step.span=drive/cadence
    lean=init ? 0 : damp(lean,clamp((speed-previousSpeed)/max(.001,dt*8),-1,1),10,dt)
    previousYaw=yaw
    previousSpeed=speed
    if(init) {
      for(const leg of legs)leg.resume=leg.pan=null
      move=pace
      run=step.run
      dash=step.dash
      lastMove=touch ? t : t-1
      stopSide=touch ? lead : 1
      brace=active||touch ? 0 : stopSide
      cycle=fract(touch ? age*cadence+(lead<0 ? .5 : 0) : t*cadence)
    } else {
      if(!blend && !landing && active!==traveling && move>.25)
        blend=transition(t-dt,false,.12,null,0)
      move=damp(move,pace,active ? 15 : 9,dt)
      run=damp(run,step.run,active ? 16 : 10,dt)
      dash=damp(dash,step.dash,active ? 17 : 11,dt)
      if(landing ? halted : active && (halted || !traveling)) {
        for(const leg of legs) {
          // A wall can stop a sprint on the very first tick after impact.
          // Preserve the bent knee by carrying the actual trailing ankle
          // through the stop, including the compression on touchdown.
          const {ankle,heading,pitch,bend,dz,lift}=leg
          const clearance=landing && !leg.tilt ? max(0,ankle.y-leg.sole) : lift
          // An earlier carry can expire on this very step.
          if((halted || leg.adjust) && clearance>.006 && (!leg.resume || t-leg.resume.t>=resumeSpan))
            leg.resume={t,heading,pitch,bend,lift:clearance,x:ankle.x-sin(heading)*dz,z:ankle.z-cos(heading)*dz}
        }
      }
      if(active && !traveling) {
        // On a sudden sprint out of a landing, give the trailing foot
        // at least half a stance to push off before both feet can lift.
        cycle=(stopSide>0 ? .5 : 0)+min(.238,.5*step.stanceEnd)
        for(const leg of legs) Object.assign(leg,{last:0,air:null,adjust:null,landing:0,starting:leg.side===stopSide})
      } else if(!active && traveling) {
        // Keep the nearer foot forward and settle one shoe at a time.
        stopSide=curb?.lead ?? (legs[0].ankle.z>legs[1].ankle.z ? 1 : -1)
        const start=curb ? max(t,curb.touchdown) : t
        const first=curb ? -stopSide : legs[0].ankle.y>legs[1].ankle.y ? 1 : -1
        for(const leg of legs) {
          const dest=park(leg), distance=dest.target.distanceTo(leg.anchor)
          const wait=leg.side===first ? 0 : .256
          leg.air=null
          // A full stride can be interrupted with both feet still aloft.
          // Bring the lower one down as the other gathers under the hip.
          const catchFoot=wait && leg.lift>0 ? {at:t-dt,lift:leg.lift} : null
          leg.adjust={...dest,start:start+wait,catch:catchFoot,sound:!wait && (leg.lift>.008 || distance>.13)}
        }
      }
      if(curb?.crossing)cycle=curb.cycle
      else if(active)cycle=fract(cycle+cadence*dt)
    }
    traveling=active
    if(active) lastMove=t
    const phase=cycle*TAU
    if(begin)arrival=0
    if(move>=.8 || inAir || landing)arrival=t
    const sight=attention(t,move,run,dash,steer,root.position.y,arrival,uniforms.recognition?.value)
    if(beam) {
      counterpoise(beam,t,phase,move,run,steer)
      const check=beam.weight*(.72+.28*beam.rock)*(1-.64*run)
      sight.pitch-=.184*check
      sight.eyes[1]-=.246*check
    }
    const breath=.74*sin(t*1.643+.6)+.26*sin(t*2.71)+.89*sight.inhale
    const settle=sin(PI*sat((t-lastMove)/.65))
    const clock=t%16.95
    brace=damp(brace,(1-move)*smooth(.01,.63,t-lastMove)*stopSide,active ? 14 : 10,dt)
    const weight=brace*(-1+1.66*(smooth(5.46,6.65,clock)-smooth(11.4,12.82,clock)))
    const sway=move*sin(phase-.246)
    const twist=move*cos(phase-.079+.408*run+.58*dash)
    const bob=move*cos(phase*2-(.54+1.34*run-1.08*dash))
    const hipTilt=.058*weight+.047*sway-.023*steer+.19*(slope?.bank||0)
    const hipYaw=-(.091+.047*dash)*twist-.109*steer-.066*brace
    const hip=aim(.036+.082*run+.076*dash+.28*sink,hipYaw-.13*lead*sink,hipTilt-.065*lead*sink)
    const center=V(.051*weight+.006*sin(.98*t)+sway*(.034-.019*run)+steer*(.014+.036*run),
      .923-.024*move-.058*run-.011*dash-bob*(.021+.025*run-.005*dash)+.0029*breath-.011*settle,
      -.025+.025*move-.049*run-.033*dash+.004*sin(phase*2)*move)
    if(beam) {
      center.x+=.36*beam.roll-.026*weight*beam.weight
      center.y-=.033*beam.weight*(1-.69*run)
    }
    if(slope){
      center.x+=.026*slope.bank
      center.y-=(.094+.131*(1-run)*move)*min(.76,abs(slope.pitch))+.109*abs(slope.bank)+.074*clamp(-slope.pitch,0,.7)*dash
      center.z+=.031*slope.pitch
    }
    center.z-=(.132-.089*move+.072*slide)*sink
    if(landing) {
      center.x+=.044*lead*sink
      center.y-=(.284-.131*run+.066*slide+impact.depth)*sink
    } else if(skid) center.y-=.21*skid
    if(landing && touchPose) {
      const carry=1-smooth(0,.084,age)
      center.lerp(touchPose.position,carry)
      if(beam)center.addScaledVector(beam.offset,-carry)
      hip.slerp(touchPose.rotation,carry*(1-smooth(.78,1.54,hip.angleTo(touchPose.rotation))))
    }
    ready=prepare(dt,init||beam,action?.windup && !active && !beam,active,stopSide,action?.perched)
    if(ready)setWeight(ready,center,hip,sight)
    feet.contact=touch&&!begin ? lead : 0
    if(curb) {
      if(curb.touch)feet.contact=curb.lead
      center.y-=curb.lower
      center.z-=.34*curb.lean
    }
    center.y+=riseAtHip-stepHeight
    const floor=center.y-.021
    for(let i=0;i<legs.length;i++) {
      const leg=legs[i]
      if(!curb?.crossing) {
        if(active) {
          if(stride(leg,frame,cycle,step,init) && slide<.23) feet.contact=leg.side
        } else rest(leg,t,init)
      }
      if(ready) {
        // Keep the ball planted as the heel lifts. A last step after
        // braking can still be falling into place under the crouch.
        const plant=!leg.adjust ? 1 : leg.adjust.old ? smooth(.31,.94,leg.recovery) : 0
        const heel=plant*(leg.side===ready.lead ? .139 : .438)*ready.press
        if(!active && !leg.adjust || heel>0 && heel>leg.pitch)leg.pitch=leg.bend=heel
      }
      let drop=curb ? curb.place(leg) : 0
      const base=leg.ankle.copy(leg.anchor).sub(frame.position).applyAxisAngle(Y,-yaw)
      const old=wrap(leg.yaw-yaw)
      leg.heading=leg.side*clamp(leg.side*old,-.403,.82)
      if(old!==leg.heading) {
        // Swivel about the supporting edge at the limit of hip rotation.
        const toe=leg.pitch-leg.bend
        const pivot=leg.pitch<0 ? -.05 : leg.pitch===0 ? .06
          : .173+(.045*sin(toe)>.018*cos(toe) ? Math.hypot(.045,.018) : 0)
        base.x+=pivot*(sin(old)-sin(leg.heading))
        base.z+=pivot*(cos(old)-cos(leg.heading))
        leg.yaw=yaw+leg.heading
      }
      base.x=leg.side*clamp(leg.side*base.x,.024-.124*cut,.256+.138*cut)
      base.z=clamp(base.z,-.917,.48)
      if(leg.resume && t-leg.resume.t>=resumeSpan)leg.resume=null
      const oldFoot=leg.resume || (landing && touchPose?.stance?.[i])
      const carry=leg.resume ? 1-smooth(0,resumeSpan,t-leg.resume.t) : oldFoot && 1-smooth(0,.089,age)
      let {forward,clearance}=ankle(leg,base,lead,slide,sink,oldFoot,carry)
      if(stepHeight) {
        // Keep the trailing toe on its old floor until it pushes off.
        // The free shoe rises with the hip or clears the new lip first.
        drop=min(stepHeight,clearance)
        if(!active || leg.recovery>.154)leg.stand=0
        if(leg.stand)drop=mix(leg.stand,drop,smooth(0,.154,leg.recovery))
      }
      base.y-=drop
      clearance-=drop
      if(beam)clearance=footing(beam,leg,forward,clearance,pressure(leg))
      const off=leg.hip.copy(leg.socket).applyQuaternion(hip)
      const spot=feet[i]
      const surface=!inAir && action?.sample ? shoePlane(frame,action.sample,leg,forward,slope,clearance) : action?.grade && slope
      if(!surface?.shift)leg.pan=null
      leg.tilt=surface?.tilt
      if(surface){
        onRoof(surface,leg,forward,clearance,spot,center,off)
      }else{
        const dx=center.x+off.x-base.x, dz=center.z+off.z-base.z
        const bound=sqrt(max(0,(leg.reach-.004)**2-(floor+off.y-base.y)**2))
        // First lower the hip, then shorten the reach at extreme steering
        // angles. Leave enough bend in each knee to avoid a lock or flip.
        const ratio=bound/max(1e-6,Math.hypot(dx,dz))
        if(ratio<1) {
          base.x+=dx*(1-ratio)
          base.z+=dz*(1-ratio)
        }
        const limit=base.y-off.y+sqrt(max(0,(leg.reach-.0028)**2-min(bound*bound,dx*dx+dz*dz)))
        center.y=min(center.y,limit)-.002*sat(1-abs(center.y-limit)/.008)**2
        spot.set(base.x,clearance,base.z).addScaledVector(forward,-leg.dz)
      }
      if(active && !leg.air && !slide) {
        leg.anchor.copy(spot).applyMatrix4(frame.matrixWorld)
        leg.anchor.y=0
      }
      spot.addScaledVector(forward,pressure(leg)).applyMatrix4(frame.matrixWorld)
    }
    joints.hip.b.position.copy(center)
    pose('hip',hip)
    for(const leg of legs) leg.knee=leg.solve(leg.hip.add(center),leg.ankle,leg.heading,leg.pitch,leg.bend,
      kneeAxis(leg,move,sink,steer)+(ready ? -.099*leg.side*ready.press : 0),leg.tilt)
    const accent=sin(phase*2-.57)*move
    let pitch=.031+.024*move+.19*run+.186*dash+.103*lean+.018*accent-.021*breath+
      (landing ? (.923-.408*run+.174*impact.folded)*sink : 0)+(.106+.138*move)*(slope?.pitch||0)
    let yawBody=(.103+.099*run+.035*dash)*twist+.074*brace+.197*sight.yaw+.073*steer+
      (landing ? impact.twist*lead*sink : 0)
    let rollBody=.047*weight-.039*sway-(.147+.125*run+.137*dash)*steer*move+.01*sin(1.764*t)+
      (landing ? impact.tilt*lead*sink : 0)-.088*(slope?.bank||0)+(beam?.roll||0)
    if(ready) {
      pitch=mix(pitch-.079*ready.lift,.866,ready.fold)
      yawBody=mix(yawBody,-ready.lead*.174,ready.fold)
      rollBody=mix(rollBody,ready.lead*.163,ready.fold)
    }
    if(curb)pitch+=curb.lean
    if(skid) {
      // Sit back against the slide, shoulders square across the travel.
      pitch-=.31*skid
      yawBody-=.34*lead*skid
      rollBody+=.09*lead*skid
    }
    const chest=aim(pitch,yawBody,rollBody)
    pose('spine_01',aim(pitch*.86,mix(hipYaw,yawBody,.43),.61*rollBody))
    pose('spine_02',aim(pitch*.92,mix(hipYaw,yawBody,.83),.86*rollBody))
    pose('spine_03',chest)
    pose('neck',aim(.078+.054*run+.46*pitch-.59*sight.pitch,mix(yawBody,sight.yaw,.52),rollBody*.81))
    const head=aim(.028+.031*(1-move)+.043*run+.016*accent-.012*breath-sight.pitch+.302*sink,
      sight.yaw+.016*sin(t*1.21)+.021*twist-.069*brace,rollBody*.34-.109*sight.yaw+.016*sin(t*1.32))
    pose('head',head)
    const body={t,phase,move,run,dash,chest,breath,steer,settle,catchArm,lead,landing:impact,beam,ready}
    for(const leg of legs) arm(rig,leg,body)
    if(beam)joints.hip.b.position.add(beam.offset)
    uniforms.look.value.set(...sight.eyes)
    uniforms.motion.value.set(-(.63+.059*dash)*move*sin(phase-.94+.37*dash)-.31*steer,
      -(.84+.07*dash)*move*cos(phase*2-1.61-1.36*run+.41*dash)+.047*breath,
      sat(.265*move+.547*run+.139*dash+.087*accent),speed)
    uniforms.time.value=t
    if(landing) {
      uniforms.look.value.w=mix(uniforms.look.value.w,-.86,catchArm)
      uniforms.motion.value.y=mix(uniforms.motion.value.y,sin(age*27-2.9),catchArm)
    }
    if(stunt) {
      stuntAge+=dt
      stuntTravel+=speed*dt
      feet.contact=0
      if(stunt==='roll') {
        // Turn with the ground covered. In place, finish on the clock.
        // The motor's slide lasts .62 s and the roll is spread over it.
        const u=paced ? stuntAge/.62 : max(stuntAge/.64,min(stuntTravel/2.9,stuntAge/.36))
        fly.tumble(u,stuntSide)
        if(u>=1) {
          stuntAge=-1
          feet.contact=stuntSide
        }
      } else {
        const rise=smooth(.4,.74,stuntAge)
        const weight=(1-smooth(.62,.8,stuntAge))*(1-smooth(1.4,3.6,speed))
        if(weight<=0) stunt=feet.stunt=null
        else threePoint(weight,rise)
      }
    }
    if(inAir) fly(t,dt,travelSpeed,begin||!airborne,action)
    feet.act=stunt || (skid>.3 ? 'skid' : inAir ? fly.turn || action.move || null : null)
    if(blend && !blend(t)) blend=null
    if(hop && (!inAir || !hop(root,joints.hip.b.position,dt,next)))hop=null
    airborne=inAir
    root.updateMatrixWorld(true)
    eyes.set(0,.107,.096).applyQuaternion(joints.head.q.clone().invert()).applyMatrix4(joints.head.b.matrixWorld)
    if(inAir) {
      const settle=smooth(.203,.083,action.touchdown??Infinity)
      flyingFoot(joints,'_l',feet[0],settle)
      flyingFoot(joints,'_r',feet[1],settle)
    }
  }
}

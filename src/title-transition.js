// Eyes Open: the one title transition Nathan picked. The loading
// screen is a mask close-up — two white lenses blinking on dark red
// webbing (index.html #dawn-eyes, screen.css). When loading finishes
// the drawn lenses morph onto the character's real lenses and fade
// only once they sit exactly on them, then one continuous camera
// move arcs around the shoulder and settles on the gameplay camera.
//
// The morph target is NOT guessed from anatomical coordinates: the
// idle pose lowers and offsets the head by centimetres (measured:
// Spidermiles' lens pair centres at (595,440) in a 1280x720 intro
// frame, not screen centre, and 149px below the old formula's
// target). main.js projects the actor's live eye position every
// frame of the morph and tracks it, so head sway, camera roll and
// aspect cannot pull the fade off the real lenses.
export const EYES_INTRO = {id:'eyes', name:'Eyes Open', duration:3400}

// Buffer before the morph: the first realtime frames carry the
// uploads, program links and streaming the loading warmups could
// not reach (full resolution, the intro camera's own frustum, live
// systems stepping). Starting the animation on those frames puts
// the spike inside it and ruins the point, so main.js renders the
// arc's poses behind the still-opaque eyes, then holds here until
// frame times settle. A tap hurries the minimum, never the
// stability check; the cap keeps a slow device from waiting forever.
export const INTRO_WARM_POSES = [0,.15,.3,.45,.6,.75,.9,1,.75,.5,.25,0]
export function createSettleGate({minMs=900,maxMs=4500,stableFrames=10}={}){
  let start=null,samples=[],waited=0
  const gate={
    ready:false,elapsed:0,frames:0,median:0,worst:0,
    reset(now){start=now;samples=[];gate.ready=false;gate.elapsed=0;gate.frames=0},
    sample(now,frameMs,{hurry=false}={}){
      if(gate.ready)return true
      if(start===null)start=now
      // A hidden tab's gap is not a frame; start the stability clock
      // over. But the cap must survive the reset: a device whose
      // every frame takes over a second would otherwise reset
      // forever and never leave the buffering screen. Credit each
      // gap a second toward the cap (a hidden minute earns no more
      // than a slow frame) and open once the cap is spent.
      if(frameMs>1000){
        waited+=1000
        gate.reset(now)
        gate.ready=waited>=maxMs
        return gate.ready
      }
      gate.elapsed=now-start
      gate.frames++
      samples.push(frameMs)
      if(samples.length>stableFrames)samples.shift()
      const need=hurry?Math.min(6,stableFrames):stableFrames
      const window=samples.slice(-need)
      const sorted=[...window].sort((a,b)=>a-b)
      gate.median=sorted[Math.floor(sorted.length/2)]??0
      gate.worst=window.length?Math.max(...window):0
      const settled=window.length>=need&&
        gate.worst<=Math.max(55,gate.median*2.2)
      gate.ready=gate.elapsed>=maxMs||
        (gate.elapsed>=(hurry?300:minMs)&&settled)
      return gate.ready
    }}
  return gate
}

const clamp01 = v => Math.min(1,Math.max(0,v))
const smooth = v => { v=clamp01(v); return v*v*(3-2*v) }
const easeInOut = v => { v=clamp01(v); return v<.5 ? 4*v*v*v : 1-((-2*v+2)**3)/2 }
const lerp = (a,b,t) => a+(b-a)*t
const lerp3 = (a,b,t) => ({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),z:lerp(a.z,b.z,t)})

// One frame of the intro. `anchor` is the character's feet, `yaw` the
// heading control will inherit, `target` the exact gameplay camera
// position this frame, `eye` the actor's live eye position. Starts
// face to face with the eyes centred, holds while the drawn lenses
// morph and fade (no roll until they are gone), then arcs around
// the right shoulder and blends onto the live gameplay camera.
export function introPose(t,anchor,yaw,target,eye){
  const fwd = {x:Math.sin(yaw),z:Math.cos(yaw)}
  const right = {x:fwd.z,z:-fwd.x}
  const at = (forward,rightward,height) => ({
    x:anchor.x+fwd.x*forward+right.x*rightward,
    y:anchor.y+height,
    z:anchor.z+fwd.z*forward+right.z*rightward})
  const eyes = eye ? {x:eye.x,y:eye.y,z:eye.z}
    : {x:anchor.x,y:anchor.y+1.53,z:anchor.z}
  const chest = {x:anchor.x,y:anchor.y+1.35,z:anchor.z}
  const move = easeInOut((t-.34)/.66)
  const start = {x:eyes.x+fwd.x*.62,y:eyes.y+.02,z:eyes.z+fwd.z*.62}
  const mid = at(-.4,2.6,1.85)
  const a=lerp3(start,mid,move), b=lerp3(mid,target,move)
  let pos=lerp3(a,b,move)
  const blend=smooth((t-.68)/.32)
  pos=lerp3(pos,target,blend*.55)
  if(t>=1) pos={...target}
  return {position:pos,
    look:lerp3(eyes,chest,smooth((t-.42)/.45)),
    // No roll while the drawn lenses are on screen: the overlay
    // cannot roll with the camera, so rolling early shears the
    // morph off the real lenses.
    roll:.05*Math.sin(Math.PI*clamp01((t-.42)/.58)),
    fov:5*(1-move),turn:0,crouch:0,blend}
}

// The real lens pair for a person/outfit, in anatomical millimetres
// (layers.js maskPaint, spidermiles-features.js portrait): centre
// offset/radii of one lens, the pair's half extents calibrated
// against captured intro frames (the lens plane sits behind the
// eye point, so projected extents run ~7% under anatomical), and the centre's height relative to
// Spidermiles' own mask (the actor eye position tracks that one).
const HEIGHTS = {rook:1,tam:.965,nia:1.035,kai:1.025,spidermiles:.985,peter:.995}
export function lensSpec(personId,outfit){
  const height = HEIGHTS[personId] ?? 1
  const suit = outfit?.suit
  let spec
  if(suit?.baked) // Baked/shell mask: angular lensD polygon, frame +6mm.
    spec = {family:'baked',cx:37,cy:1628,rx:23,ry:28,halfW:57,halfH:28,lift:7,
      tilt:0,trim:'#0a0a0e'}
  else if(outfit?.id==='black-symbiote')
    spec = {family:'black',cx:31,cy:1622,rx:32,ry:54,halfW:64,halfH:54,
      tilt:-.40,trim:'#0d1526'}
  else if(suit) // Procedural suit mask (Ghost-Spider included).
    spec = {family:'generic',cx:34,cy:1618,rx:25.5,ry:47,halfW:60,halfH:47,
      tilt:-.15,trim:{red:'#c8102e',gold:'#d9a441',pink:'#fa4d9e'}[suit.trim] ?? '#14141c'}
  else if(personId==='spidermiles')
    spec = {family:'miles',cx:35,cy:1619,rx:27.5,ry:52,halfW:62,halfH:52,
      tilt:-.16,trim:'#c8102e'}
  else // A bare face: the painted eyes.
    spec = {family:'face',cx:29,cy:1615,rx:14,ry:11,halfW:40,halfH:11,
      tilt:-.1,trim:'#14141c'}
  return {...spec,height,
    halfW:spec.halfW*height/1000,halfH:spec.halfH*height/1000,
    centreLift:(spec.lift??spec.cy-1619+4)*height/1000}
}

// Drawn lens outlines in the #dawn-eyes viewBox (-75 -62 150 124,
// preserveAspectRatio="none": stretched wide on the loading screen,
// the morph's non-uniform scale restores the true shape exactly as
// it lands). One rim path (the outline grown by the trim width)
// and one white path per side, matching the shader's outline:
// teardrop ellipse with taper and tilt, or the baked polygon.
const BAKED_POLY = [[-22,-17],[-15,7],[-2,22],[22,30],[24,7],[15,-19],[-7,-26]]
function outline(spec,side,grow){
  const pts=[]
  if(spec.family==='baked'){
    for(const [x,y] of BAKED_POLY)
      pts.push([side*(spec.cx+x*(spec.rx+grow)/spec.rx),
        -(y*(spec.ry+grow)/spec.ry)])
  }else{
    const rx=spec.rx+grow,ry=spec.ry+grow
    for(let i=0;i<28;i++){
      const a=i/28*Math.PI*2
      let x=Math.cos(a)*rx,y=Math.sin(a)*ry
      // Taper toward the pointed inner-bottom tip, as the shader does.
      const taper=1+.34*smooth((8-y)/60)+.16*smooth((y-20)/34)
      x=x/taper-9*Math.abs(Math.sin(a))**3
      const c=Math.cos(spec.tilt),s=Math.sin(spec.tilt)
      const qx=x*c-y*s,qy=x*s+y*c
      pts.push([side*(spec.cx+qx),-qy])
    }
  }
  return 'M'+pts.map(([x,y])=>x.toFixed(1)+' '+y.toFixed(1)).join(' L')+' Z'
}
export function lensPaths(spec){
  return [-1,1].map(side=>({
    rim:outline(spec,side,4.5),
    white:outline(spec,side,0)}))
}
// The drawn pair's bounding box as fractions of the SVG element.
export function drawnBox(spec,rect){
  const fx=(spec.halfW*1000/spec.height+75)/150
  const fy=(spec.halfH*1000/spec.height+62)/124
  return {left:rect.left+(1-fx)*rect.width,top:rect.top+(1-fy)*rect.height,
    width:(2*fx-1)*rect.width,height:(2*fy-1)*rect.height}
}

// Project the real lens pair to a screen box. `project` maps a
// world point {x,y,z} to CSS pixels {x,y}; centre/right/up are the
// actor's eye position and head axes (unit vectors), half extents
// in metres. Rotation comes from the projected right axis, so a
// tilted head tilts the overlay with it.
export function projectLensBox(centre,right,up,spec,project){
  const at=(r,u)=>project({x:centre.x+right.x*r+up.x*u,
    y:centre.y+right.y*r+up.y*u,z:centre.z+right.z*r+up.z*u})
  const c=at(0,0),r=at(spec.halfW,0),l=at(-spec.halfW,0)
  const t=at(0,spec.halfH),b=at(0,-spec.halfH)
  return {cx:c.x,cy:c.y,
    width:Math.hypot(r.x-l.x,r.y-l.y),
    height:Math.hypot(t.x-b.x,t.y-b.y),
    angle:Math.atan2(r.y-l.y,r.x-l.x)}
}

// The CSS transform (origin 0 0) that carries the drawn lens box
// from its loading-screen place to the real lens box at morph
// progress p (0..1, eased here), tracking the live target box.
export function eyesMorph(rect,start,target,p){
  const e=easeInOut(p)
  const cx=lerp(start.left+start.width/2,target.cx,e)
  const cy=lerp(start.top+start.height/2,target.cy,e)
  const w=lerp(start.width,target.width,e)
  const h=lerp(start.height,target.height,e)
  const angle=target.angle*e
  const sx=w/start.width,sy=h/start.height
  const cos=Math.cos(angle),sin=Math.sin(angle)
  // Map the drawn box centre (in element-local px) onto (cx,cy).
  const lx=start.left+start.width/2-rect.left
  const ly=start.top+start.height/2-rect.top
  const tx=cx-rect.left-(cos*sx*lx-sin*sy*ly)
  const ty=cy-rect.top-(sin*sx*lx+cos*sy*ly)
  return `matrix(${cos*sx},${sin*sx},${-sin*sy},${cos*sy},${tx},${ty})`
}
export const eyesOpacity = p => p<.78 ? 1 : p>=1 ? 0 : clamp01(1-(p-.78)/.22)

// Eyes Open: the one title transition Nathan picked. The loading
// screen is a mask close-up — two white lenses blinking on dark red
// webbing (index.html #dawn-eyes, screen.css). The drawn lenses
// NEVER transform: no scale, translate or morph at any point. They
// are drawn at the real pair's true aspect from the first loading
// frame, and when loading finishes the camera is placed (lensCamera
// below) so the character's real lenses already sit exactly behind
// the drawn ones. The background fades, the drawn lenses fade by
// opacity alone onto the identical real pair, and only once they
// are gone does one continuous camera move arc around the shoulder
// and settle on the gameplay camera. The sim is frozen while the
// drawn lenses are on screen (main.js), so the head cannot sway
// the real pair out from behind them mid-fade.
export const EYES_INTRO = {id:'eyes', name:'Eyes Open', duration:3400}
// The drawn lenses hold opaque while the background clears, fade
// over this stretch of the intro, and the camera does not move
// until they are fully gone.
export const INTRO_FADE = {from:.10,to:.30}
// The intro camera's fov lift over gameplay at the aligned pose,
// easing out over the arc. The alignment solve uses the lifted fov.
export const INTRO_FOV_LIFT = 5

// Buffer before the reveal: the first realtime frames carry the
// uploads, program links and streaming the loading warmups could
// not reach (full resolution, the intro camera's own frustum, live
// systems stepping). Starting the animation on those frames puts
// the spike inside it and ruins the point, so main.js renders the
// arc's poses twice behind the still-opaque eyes (one pass can
// leave per-frame upload budgets half-spent), then holds the exact
// aligned pose here until frame times settle AND streamed tiles
// have stopped arriving — a tile landing mid-fade uploads inside
// the animation no matter how stable the frames before it were.
// A tap hurries the minimum and the streaming wait, never the
// stability check; the caps keep a slow device from waiting forever.
const WARM_PASS = [0,.15,.3,.45,.6,.75,.9,1,.75,.5,.25,0]
export const INTRO_WARM_POSES = [...WARM_PASS,...WARM_PASS.slice(1)]
export function createSettleGate({minMs=1100,maxMs=6000,stableFrames=12}={}){
  let start=null,samples=[],waited=0
  const gate={
    ready:false,elapsed:0,frames:0,median:0,worst:0,
    reset(now){start=now;samples=[];gate.ready=false;gate.elapsed=0;gate.frames=0},
    sample(now,frameMs,{hurry=false,busy=false}={}){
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
      // Streaming still arriving: those frames prove nothing about
      // the animation's, because the next tile's upload has not
      // happened yet. Stability restarts once the queue drains.
      if(busy&&!hurry)samples=[]
      else{
        samples.push(frameMs)
        if(samples.length>stableFrames)samples.shift()
      }
      const need=hurry?Math.min(6,stableFrames):stableFrames
      const window=samples.slice(-need)
      const sorted=[...window].sort((a,b)=>a-b)
      gate.median=sorted[Math.floor(sorted.length/2)]??0
      gate.worst=window.length?Math.max(...window):0
      // No skipped frame in the window: the worst frame may not run
      // much past the median cadence. (The old flat 55ms allowance
      // called a 50ms hitch at 60Hz "settled".)
      const settled=window.length>=need&&
        gate.worst<=gate.median*1.6+6
      gate.ready=gate.elapsed>=maxMs||
        (hurry&&gate.elapsed>=2500)||
        (gate.elapsed>=(hurry?300:minMs)&&settled&&(!busy||hurry))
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
// position, `eye` the actor's live eye position, `align` the
// lensCamera solve that puts the real lenses behind the static
// drawn pair. The camera holds that aligned pose, level and
// unrolled, until the drawn lenses have fully faded, then arcs
// around the right shoulder and blends onto the gameplay camera.
export function introPose(t,anchor,yaw,target,eye,align=null){
  const fwd = {x:Math.sin(yaw),z:Math.cos(yaw)}
  const right = {x:fwd.z,z:-fwd.x}
  const at = (forward,rightward,height) => ({
    x:anchor.x+fwd.x*forward+right.x*rightward,
    y:anchor.y+height,
    z:anchor.z+fwd.z*forward+right.z*rightward})
  const eyes = eye ? {x:eye.x,y:eye.y,z:eye.z}
    : {x:anchor.x,y:anchor.y+1.53,z:anchor.z}
  const chest = {x:anchor.x,y:anchor.y+1.35,z:anchor.z}
  const move = easeInOut((t-INTRO_FADE.to)/(1-INTRO_FADE.to))
  // The aligned pose: in front of the lens centre by the solved
  // distance, offset sideways/up so the pair projects onto the
  // drawn pair's exact screen place, looking level (parallel to
  // the character's facing) so the projection is undistorted.
  // Without a solve (the pre-buffer framing in main.js) it is a
  // plain face-to-face close-up.
  const centre = {x:eyes.x,y:eyes.y+(align?.centreLift??0),z:eyes.z}
  const distance = align?.distance??.62
  const start = {x:centre.x+fwd.x*distance+right.x*(align?.offsetRight??0),
    y:centre.y+(align?.offsetUp??.02),
    z:centre.z+fwd.z*distance+right.z*(align?.offsetRight??0)}
  const level = {x:start.x-fwd.x*distance,y:start.y,z:start.z-fwd.z*distance}
  const mid = at(-.4,2.6,1.85)
  const a=lerp3(start,mid,move), b=lerp3(mid,target,move)
  let pos=lerp3(a,b,move)
  const blend=smooth((t-.68)/.32)
  pos=lerp3(pos,target,blend*.55)
  if(t>=1) pos={...target}
  return {position:pos,
    look:lerp3(level,chest,smooth((t-.38)/.42)),
    // No roll while the drawn lenses are on screen: the overlay
    // cannot roll with the camera, so rolling early shears the
    // real pair out from behind the drawn one.
    roll:.05*Math.sin(Math.PI*clamp01((t-.38)/.62)),
    fov:INTRO_FOV_LIFT*(1-move),turn:0,crouch:0,blend}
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
  if(['across','acrossv2','acrossv3'].includes(suit?.baked))
    // Across (Miles): tall rounded oval lensDacross, red rim +6mm.
    // halfW keeps the baked pair's calibrated ~0.92 of the white
    // outer extent (37+22); halfH is the oval's anatomical ry.
    spec = {family:'across',cx:37,cy:1628,rx:21.5,ry:34,halfW:55,halfH:34,lift:7,
      tilt:.22,trim:'#e60d1f'}
  else if(suit?.baked) // Baked/shell mask: angular lensD polygon, frame +6mm.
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

// Drawn lens outlines in the #dawn-eyes viewBox (-75 -62 150 124).
// The element keeps the viewBox's exact aspect (screen.css), so the
// drawn pair has the real pair's true shape and proportions from
// the first loading frame — nothing is stretched, and nothing has
// to be un-stretched later. One rim path (the outline grown by the trim width)
// and one white path per side, matching the shader's outline:
// teardrop ellipse with taper and tilt, or the baked polygon.
const BAKED_POLY = [[-22,-17],[-15,7],[-2,22],[22,30],[24,7],[15,-19],[-7,-26]]
function outline(spec,side,grow){
  const pts=[]
  if(spec.family==='baked'){
    for(const [x,y] of BAKED_POLY)
      pts.push([side*(spec.cx+x*(spec.rx+grow)/spec.rx),
        -(y*(spec.ry+grow)/spec.ry)])
  }else if(spec.family==='across'){
    // lensDacross outline: superellipse (e=2.2) egg, narrower at
    // the bottom, top leaning out by spec.tilt (layers.js).
    const rx=spec.rx+grow,ry=spec.ry+grow
    const c=Math.cos(spec.tilt),s=Math.sin(spec.tilt)
    for(let i=0;i<36;i++){
      const a=i/36*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a)
      const y=ry*Math.sign(sa)*Math.abs(sa)**(2/2.2)
      const taper=1-.22*smooth((6-y)/38)-.06*smooth((y-14)/20)
      const x=rx*taper*Math.sign(ca)*Math.abs(ca)**(2/2.2)
      pts.push([side*(spec.cx+c*x+s*y),-(-s*x+c*y)])
    }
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
// in metres. Kept for measuring the alignment; the transition
// itself never moves the drawn lenses to meet this box.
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

// Where the camera must sit so the real lens pair projects exactly
// onto the static drawn pair. `rect` is the #dawn-eyes element's
// box in CSS pixels, `viewport` the canvas's CSS size, `fov` the
// camera's vertical fov in degrees at the aligned pose. Matching
// the height matches the width too: the drawn box and the real
// pair share an aspect (the element keeps the viewBox's), and a
// pinhole camera scales both axes by the same focal length. The
// offsets shift the projection from screen centre to the drawn
// pair's centre while the camera keeps looking level, so the pair
// is translated on screen without any perspective shear.
export function lensCamera(spec,rect,viewport,fov){
  const drawn=drawnBox(spec,rect)
  const tan=Math.tan(fov*Math.PI/360)
  const distance=spec.halfH*viewport.height/(tan*drawn.height)
  const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2
  return {distance,centreLift:spec.centreLift,drawn,
    offsetRight:(.5-cx/viewport.width)*2*distance*tan*viewport.width/viewport.height,
    offsetUp:(cy/viewport.height-.5)*2*distance*tan}
}

// The drawn lenses' opacity at intro progress t: opaque while the
// background clears, then a smooth fade onto the real pair that is
// already exactly behind them. Opacity is the only property of
// the drawn lenses that ever changes after the blink stops.
export const eyesOpacity = t =>
  1-smooth((t-INTRO_FADE.from)/(INTRO_FADE.to-INTRO_FADE.from))

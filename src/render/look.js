import {Vector2,Vector3,Vector4,MathUtils,CustomBlending,AddEquation,OneFactor,DstAlphaFactor,
  SrcAlphaFactor,OneMinusSrcAlphaFactor} from 'three'

const {smoothstep,clamp}=MathUtils

// Every printed effect has one gain. A level is a preset of all of them,
// so a slow machine can shed the print before it sheds resolution.
//   screen  dots on half-lit and lamplit surfaces    hatch  lines in shadow
//   ink     contour and crease lines                  plates colour layers out of register
//   ghost   doubled plates on fast motion             group  tone families, warm light, violet shade
//   rim     hot edge of a cast shadow, lit corners    glass  sky mirrored in dark panes
//   rooms   varied lamp colours behind windows        layers stepped haze between skylines
//   glow    screened halo of lamps and signs          flourish  bursts, speed lines, impact panels
// The tone groups and the layered air are off at every level: they lift
// the shade into a pale violet and veil the far city, and the evening
// loses its dark canyons and its contrast. look.set() can still raise them.
export const levels=[
  {screen:0,hatch:0,ink:.6,plates:.7,ghost:0,group:0,rim:.6,glass:1,rooms:1,layers:0,glow:0,flourish:0},
  {screen:.8,hatch:.8,ink:1,plates:1,ghost:.7,group:0,rim:1,glass:1,rooms:1,layers:0,glow:.7,flourish:1},
  {screen:1,hatch:1,ink:1,plates:1,ghost:1,group:0,rim:1,glass:1,rooms:1,layers:0,glow:1,flourish:1}
]
// Distance between dots as a fraction of the picture height.
const pitch=1/96
const kinds={burst:0,lines:1,impact:2}
// How strongly a run at its peak draws the speed lines.
const PEAK=.8

// Pure style gating (unit-tested): every printed/comic effect is scaled by
// `comic` = 1-real, so Real style gets none of them. extra.y carries that
// comic amount to the finish pass, whose impressionInk blue/red clone
// (gesture.frag) must be gated on it: extra.x is flourish, extra.z is real.
// press.z is the doubled-plate ghost gain; it is exactly 0 in Real.
export function styleGains(gain,paint,real,fovPitch=0,dayAmt=0){
  const comic=1-real
  // Comic daytime: the print was tuned for the sunset painting. At
  // noon the full halftone/hatch over bright walls, misregistered
  // plates and the ember shadow-rim read as noise, not print, so
  // those four ease off as the sun climbs (dayAmt = comicDay ramp,
  // 0 at sunset/night, 1 by mid-morning). Ink contour, flourishes,
  // rooms, glass and glow keep full strength: they are the identity.
  const print=1-.45*dayAmt, register=1-.4*dayAmt
  return {
    tone:[gain.screen*paint*comic*print,gain.hatch*paint*comic*print,fovPitch,gain.rooms*paint],
    grade:[gain.group*paint*comic,gain.rim*paint*comic*(1-.5*dayAmt),gain.glass*paint,gain.layers*paint*comic],
    press:[gain.ink*comic,gain.plates*comic*register,gain.ghost*comic*(1-.3*dayAmt),gain.glow*(1-.68*real)],
    extra:[gain.flourish*paint*comic,comic,real,(gain.pc??0)*real]
  }
}

export function look(ctx){
  const {u,camera}=ctx
  const gain={...levels[2]}
  const tone=u.tone={value:new Vector4()}
  const grade=u.grade={value:new Vector4()}
  const press=u.press={value:new Vector4()}
  const extra=u.extra={value:new Vector4()}
  // The gain of the layered air, and the hour without the shade of a canyon.
  const mist=u.mist={value:new Vector2()}
  // Screen position, age from 0 to 1 and strength of each flourish.
  const burst=u.burst={value:new Vector4(.5,.5,1,0)}
  const dash=u.dash={value:new Vector4(.5,.5,0,0)}
  const panel=u.panel={value:new Vector4(.5,.5,1,0)}
  const marks=[burst,dash,panel].map((uniform,i)=>({uniform,at:new Vector3(),start:-10,life:[.3,.2,.34][i],power:0}))
  const point=new Vector3()
  let level=2,hold=0,armed=false,holding=false,was='ground',fall=0,sweep=0,auto=true

  let chosen=2,ceiling=2,pcWanted=false
  function quality(n,pc=false){
    chosen=clamp(Math.round(n),0,levels.length-1)
    level=Math.min(chosen,ceiling)
    Object.assign(gain,levels[level])
    // PC-game grade (Nathan 2026-12-26): only the full quality
    // level in Real style gets reflective glass, aerial depth
    // and the filmic grade boost (extra.w); lower levels and
    // Comic are unchanged, governor still sheds it first.
    pcWanted=pc;gain.pc=pc&&level>=2?1:0
    return level
  }
  // The frame clock shrinks the picture when a machine falls behind.
  // The print goes with it: screens and doubled plates first, then the
  // halos and accents. scale is the side of the picture as a share of
  // its full size. The print returns once the picture has grown back.
  function fit(scale){
    const next=scale<.7?0:scale<.8?Math.min(ceiling,1):scale<.88?1:scale<.96?Math.max(ceiling,1):2
    if(next===ceiling)return
    ceiling=next
    quality(chosen,pcWanted)
  }
  function place(mark){
    point.copy(mark.at).project(camera)
    const behind=point.z>1
    mark.uniform.value.x=behind?.5:point.x*.5+.5
    mark.uniform.value.y=behind?.5:point.y*.5+.5
  }
  // ctx.flourish(kind,position,strength) draws one accent over the picture.
  //   'burst'   a jagged star at a point, 0.3 s: a catch, a pickup, a gate
  //   'lines'   short speed strokes thrown out from a point, clear of the
  //             middle of the view, 0.2 s after the last call: call it
  //             every frame while the rush lasts
  //   'impact'  wedges and a ground ring from a point, 0.34 s. Above 0.6
  //             the picture also holds for a twentieth of a second
  // position is a Vector3 in the world and is followed as the view moves,
  // or nothing for the middle of the view. strength runs from 0 to 1.5.
  // A new call of the same kind replaces the one in flight. Nothing is
  // allocated and nothing is drawn while no accent is live.
  function flourish(kind,position,strength=1){
    const mark=marks[kinds[kind]]
    if(!mark||!(strength>0)||gain.flourish<=0||(u.real?.value??0)>=.5)return
    if(position)mark.at.copy(position)
    else camera.getWorldDirection(mark.at).multiplyScalar(30).add(camera.position)
    mark.start=u.time.value
    mark.power=Math.min(1.5,strength)
    if(kind==='impact'&&strength>.6){
      hold=strength>1?.05:.034
      armed=true
    }
  }
  // The player's own moments need no call. A swing caught at speed
  // bursts at its anchor, a steep dive draws lines toward where it is
  // heading and a hard landing strikes at the feet. look.auto(false)
  // leaves all three to the caller.
  function watch(dt){
    const a=ctx.action
    if(!auto||!a||!ctx.actor)return
    const p=ctx.actor.root.position
    const speed=a.velocity.length()
    if(a.mode==='swing'&&was!=='swing'&&fall>26)
      flourish('burst',a.anchor||p,smoothstep(fall,26,58)*.75+.35)
    if(a.mode==='land'&&was!=='land'&&a.impact>19)
      flourish('impact',p,smoothstep(a.impact,19,44)*.9+.3)
    const aloft=a.mode==='air'||a.mode==='jump'
    const diving=a.dive&&aloft&&a.velocity.y<-24
    const flying=aloft||a.mode==='swing'
    // A dive draws them in full. Any flight or swing at racing pace
    // draws them fainter, and slower than that draws none. A run at its
    // peak draws them at any pace, stronger than pace alone does.
    const pace=diving?smoothstep(speed,34,70):flying?.55*smoothstep(speed,50,76):0
    const rush=Math.max(pace,flying&&speed>12?PEAK*(ctx.actor.pace?.peak??0):0)
    sweep+=(rush-sweep)*(1-Math.exp(-dt*(rush>sweep?5:9)))
    if(sweep>.02){
      const mark=marks[1]
      mark.at.copy(a.velocity).normalize().multiplyScalar(60).add(camera.position)
      mark.start=u.time.value
      mark.power=sweep*(1-(u.real?.value??0))
    }
    was=a.mode
    fall=a.mode==='swing'?0:Math.max(0,-a.velocity.y)*.6+speed*.4
  }
  ctx.tick((t,dt)=>{
    const paint=u.paint.value
    // Draw the frame of the impact first, then hold it. The flourishes
    // wait with the picture. The hold is measured in time, so a slow
    // screen holds fewer frames.
    holding=dt>0&&hold>dt*.6&&!armed
    if(holding){
      hold-=dt
      for(const mark of marks)mark.start+=dt
      return
    }
    if(!armed)hold=0
    armed=false
    if(dt>0)watch(dt)
    const fov=2*Math.tan(camera.fov*Math.PI/360)
    const real=u.real?.value??0
    // Same comicDay elevation ramp as sky.js/wash.frag (u.day.x is
    // sun elevation); 0 at sunset so the evening print is untouched.
    const dayAmt=smoothstep(u.day?.value.x??0,.06,.50)
    const gains=styleGains(gain,paint,real,fov*pitch,dayAmt)
    tone.value.set(...gains.tone)
    grade.value.set(...gains.grade)
    press.value.set(...gains.press)
    extra.value.set(...gains.extra)
    mist.value.set(gain.layers*paint,u.dusk?.value??0)
    for(const mark of marks){
      const age=(t-mark.start)/mark.life
      const live=age>=0&&age<1
      mark.uniform.value.z=live?age:1
      mark.uniform.value.w=live?mark.power*gain.flourish*paint*(1-real):0
      if(live)place(mark)
    }
  })
  // ctx.beam(material) makes a material a shaft of light for the picture:
  // a column, a ray, a gate of light drawn by any part of the game. Its
  // colour is added to what is behind it, and the picture knows where it
  // shines: the colour plates stay in register there, and none of it is
  // dragged into the strokes of a wall going by. The shader writes the
  // light already multiplied by its strength, with that strength, from
  // 0 to 1, as alpha. No line is inked round it: it writes no depth.
  function beam(material){
    return Object.assign(material,{transparent:true,depthWrite:false,blending:CustomBlending,blendEquation:AddEquation,
      blendSrc:OneFactor,blendDst:OneFactor,blendSrcAlpha:DstAlphaFactor,blendDstAlpha:OneFactor})
  }
  // ctx.mark(material) is the same for a sign painted over the picture,
  // a ring to fly through or an arrow: it covers what is behind it by
  // its alpha as paint does, and the picture treats it as it treats a
  // shaft. The shader writes its colour and, as alpha, its cover.
  function sign(material){
    return Object.assign(beam(material),{blendSrc:SrcAlphaFactor,blendDst:OneMinusSrcAlphaFactor})
  }
  quality(ctx.low?1:2)
  ctx.flourish=flourish
  ctx.beam=beam
  ctx.mark=sign
  ctx.look={
    gain,levels,quality,fit,flourish,
    get level(){return level},
    set(name,value){if(name in gain)gain[name]=+value},
    auto(on){auto=!!on},
    // A landing holds its drawing for two or three frames.
    held:()=>holding,
    // A reset or a teleport: drop the hold and every accent in flight.
    cut(){
      hold=0
      holding=armed=false
      was='ground'
      fall=sweep=0
      for(const mark of marks)mark.start=-10
    }
  }
  if(typeof __CAPTURE__!=='undefined'&&__CAPTURE__)globalThis.look=ctx.look
  return ctx.look
}

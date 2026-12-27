import {makePlayer} from '../player/index.js'
import {clone as cloneRig} from 'three/addons/utils/SkeletonUtils.js'
import {away} from '../player/cut.js'
import {onSigns} from '../player/signs.js'
import {createMotor} from './motor.js'
import {createLens} from './camera.js'
import {createFiber} from './fiber.js'
import {createRoutes} from './routes.js'
import {ends} from './dances.js'
import {canyon} from '../render/canyon.js'

export const beat=1/60

// The expansion (helicopters, subway, interiors, street life: most of a
// megabyte of code and baked NPC data) is its own chunk, asked for as
// the page starts so it downloads and parses beside the scene and the
// city build instead of inside the first chunk the loading eyes wait
// on. play() awaits the same promise, so nothing about when the
// systems are built changes.
let expansionModule=null
export function preloadExpansion(){
  if (!expansionModule) {
    expansionModule = import('../expansion/index.js')
    // play() awaits it and hears any failure there; until then a
    // failed prefetch must not surface as an unhandled rejection.
    expansionModule.catch(() => {})
  }
  return expansionModule
}

// `first` is who plays from the start, {id,asset,look}, when it is not Rook.
export async function play(ctx,asset,first,tick=async()=>{}){
  const {scene,u,camera}=ctx
  // Each person is built once, when first chosen, and kept for a change back.
  const cast=new Map()
  // Spidermiles and Peter Parker wear Rook's rig with a different look.
  // Clone the scan before anyone is cut from it: cutting replaces the scan
  // in its scene, so the original cannot be cut a second time. The spare
  // stays pristine as the template; each of them is cut from a clone of it.
  const spare={scene:cloneRig(asset.scene)}
  const clones=new Map()
  const baseFor=id=>{
    if(id!=='spidermiles'&&id!=='peter')return asset
    if(!clones.has(id))clones.set(id,{scene:cloneRig(spare.scene)})
    return clones.get(id)
  }
  const build=(id,model,look,sewn=null)=>{
    if(!cast.has(id))cast.set(id,makePlayer(model||baseFor(id),u,look,sewn))
    return cast.get(id)
  }
  // The same, with the costly cutting done in a worker first (player/cut.js):
  // for others in the city, made while the game plays. Anyone chosen in the
  // meantime is built at once, as before, and kept.
  const others=new Set()
  const later=async(id,model,look)=>{
    if(!cast.has(id)){
      const source=model||baseFor(id)
      const sewn=await away(source,id)
      if(!cast.has(id))others.add(id)
      return build(id,source,look,sewn)
    }
    return cast.get(id)
  }
  // Those built only for the others, let go when they are gone: out of the
  // GPU, and out of memory too but for Rook, whose model is the city's
  // own and cannot be cut again. Says who was let go, to be fetched again
  // if they are chosen.
  const textures=material=>new Set(Object.values(material?.uniforms??{}).map(u=>u?.value).filter(v=>v?.isTexture))
  function uncast(){
    const gone=[]
    for(const id of others){
      const made=cast.get(id)
      if(!made||made===actor)continue
      const body=made.root.getObjectByProperty('isSkinnedMesh',true)
      body?.geometry.dispose()
      // Rook, Spidermiles and Peter share the city's one scan: keep them.
      if(id==='rook'||id==='spidermiles'||id==='peter')continue
      others.delete(id)
      // Its paint, cloth and bones are its own; a texture the player is
      // drawn with too is left.
      const kept=textures(actor.root.getObjectByProperty('isSkinnedMesh',true)?.material)
      for(const texture of textures(body?.material))if(!kept.has(texture))texture.dispose()
      body?.skeleton.dispose()
      body?.customDepthMaterial?.dispose()
      body?.material.dispose()
      cast.delete(id)
      gone.push(id)
    }
    return gone
  }
  let playing=first?.id||'rook'
  let actor=build(playing,first?.asset,first?.look)
  scene.add(actor.root)
  await tick('player')
  const motor=createMotor(ctx)
  ctx.actor=actor
  ctx.action=motor.action
  const lens=createLens(camera,motor,ctx)
  const fiber=createFiber(ctx)
  // The city's race, or a course a player made in its place (course below).
  const own=createRoutes(ctx)
  let routes=own
  await tick('routes')
  const {createExpansion}=await preloadExpansion()
  const expansion=await createExpansion(ctx,{motor,lens,routes:{get state(){return routes.state}},
    respawn:(position,heading)=>reset({position,heading,start:t}),summit:()=>summit(),tick})
  const shade=canyon(ctx.towers??ctx.shapes,ctx.canyon)
  const standoff=onSigns(ctx)
  const state={paused:false,paint:true,night:false,summit:false}
  let frame=0,t=0,twilight=0,origin=0

  function animate(first=false){
    const p=motor.position
    const wind=.50+Math.sin(t*.97+.052*p.x)*.13+Math.cos(t*1.59+.037*p.z)*.09
    u.time.value=t
    u.wind.value=Math.min(1,wind+.28*lens.flight+.118*Math.sin(2.19*t))
    u.focus.value=lens.focus
    u.vision.value=lens.flight
    const key=shade(p,motor.velocity,first?0:beat)
    const phase=twilight*twilight*(3-2*twilight)
    u.dusk.value=phase
    u.night.value=phase+(1-phase)*key
    actor.root.rotation.y=motor.yaw
    // The solids the drawn figure may not enter, as the motor sees them now.
    motor.limits.gather(p)
    actor.limits=motor.limits
    motor.action.lookPitch=lens.pitch
    actor.update(t,first?0:beat,motor.runSpeed,first,motor.action)
    if(!first&&Math.abs(p.y)<3.1&&actor.feet.contact)
      ctx.footfall?.(actor.feet,Math.min(1.,.3+motor.runSpeed*.113),t)
    fiber.step(t,first?0:beat,motor,actor,camera)
  }

  function reset({position,heading,view,start=0,scoreTime=start}={}){
    state.summit=false
    t=origin=start
    ctx.scoreOffset=scoreTime-start
    ctx.cut?.()
    frame=0
    twilight=+state.night
    routes.reset()
    motor.reset(position,heading,start)
    actor.root.position.copy(motor.position).add(standoff(motor.position,motor.action,0))
    lens.reset(view)
    fiber.reset()
    animate(true)
  }

  function step(input,look){
    if(state.paused)return
    t=origin+(++frame)*beat
    lens.look(look)
    if(look?.locked)input.locked=true
    // Dancing: any move, jump or swing ends it; the glide moves her back.
    if(actor.dancing){
      if(ends(input))actor.toggleDance()
      else {
        // On the spot while a race waits or runs: no dance moves her there.
        if(routes.state==='idle')input.glide=actor.travel
        // After each spin she faces the way she came: the next glide goes back.
        motor.yaw+=actor.flipDance()
      }
    }
    expansion.before(t,beat,input)
    motor.step(t,beat,input,lens.yaw,lens.pitch)
    expansion.after(t,beat)
    // A thrown corner swing asks the view to come round with it.
    if(motor.action.swivel)lens.look({dx:motor.action.swivel,locked:look?.locked})
    // Climbing the face of an awning can carry the body well away
    // from the wall. The view and the rig must share that displacement.
    actor.root.position.copy(motor.position).add(standoff(motor.position,motor.action,beat))
    twilight+=Math.min(beat,Math.max(-beat,+state.night-twilight))
    // Animate the actor BEFORE the lens: first person locks the
    // eye to the rig's eyes, so the camera must read this tick's
    // pose, not last tick's -- reading it before animate() was
    // the body drifting in front of a stationary camera at swing
    // speed. The boom only gains the same one-tick freshness.
    animate()
    lens.update(beat,input,actor.root.position,routes.target)
    routes.step(t,beat,motor,input)
  }

  function listen(){
    const {x,y,z}=motor.position
    const {mode,age,hand,tension,impact}=motor.action
    return {t,scoreTime:t+ctx.scoreOffset,x,y,z,yaw:lens.yaw,wind:u.wind.value,foot:actor.feet.contact,
      paused:state.paused,speed:mode==='ground'||mode==='land'||mode==='swim'?motor.runSpeed:motor.velocity.length(),
      mode,age,hand,tension,impact,vy:motor.velocity.y,act:actor.feet.act,peak:actor.pace.peak,
      pullQuality:motor.action.pullQuality,pullAge:motor.action.pullAge,
      corners:(motor.action.cornerLeft?1:0)|(motor.action.cornerRight?2:0),
      water:motor.action.water,splash:motor.action.splash,
      immersion:motor.action.immersion,splashAge:motor.action.splashAge,stroke:actor.feet.stroke??0,
      crossing:ctx.crossing===true,borough:ctx.borough===true,placed:ctx.placedSounds!==false,
      mark:routes.mark,fp:lens.viewBlend??0,
      // FP realism audio hooks: heartbeat under low health,
      // wet-street footstep slap (sound/scene.js).
      health:expansion.health?expansion.health.hp/100:1,
      wet:expansion.atmosphere?.current?.wet??0,
      // Tunnel wind aboard the subway, from the train's speed.
      // Depth-gated like the lens, so a ride ended by teleport or a
      // race cannot leave tunnel wind playing on the surface.
      train:motor.position.y<-18.6
        ? expansion.subway.feel?.amount??0 : 0}
  }

  function render(dt,hide=false){
    u.paint.value=+state.paint
    expansion.frame()
    routes.draw(camera,{paused:state.paused,hide})
    ctx.render(t,dt,motor.position,actor)
    routes.painted(dt,ctx.canvas)
  }

  // The race starts from the summit: the clock starts on leaving the roof.
  function summit(){
    // Look out toward the river, down at the first sphere. Keep Rook
    // aligned with forward input.
    const yaw=ctx.summit?.yaw??0
    reset({position:ctx.summit?.position??[94,460,294],heading:Math.PI+yaw,start:t,
      view:{yaw,pitch:.85,zoom:6.10}})
    state.summit=true
  }

  // Someone else takes the same place, pose and outfit. Without a model,
  // Rook from the scene pack.
  function swap(id,model,look){
    const next=build(id,model,look)
    if(next===actor)return next
    // The one who leaves stops dancing, so they do not resume on return.
    if(actor.dancing)actor.toggleDance()
    next.root.position.copy(actor.root.position)
    next.root.rotation.copy(actor.root.rotation)
    next.setHood?.(actor.hoodUp)
    next.wear(actor.outfit)
    scene.remove(actor.root)
    scene.add(next.root)
    actor=ctx.actor=next
    playing=id
    // The offline capture build measures whoever plays.
    if(typeof __CAPTURE__!=='undefined'&&__CAPTURE__)globalThis.rook=next
    animate(true)
    return next
  }

  // Race a course a player made (courses/) in place of the city's, or with
  // none the city's again. `race` and what the game reports stay the city's.
  function course(other){
    if((other||own)===routes)return
    routes.draw(camera,{hide:true})
    routes=other||own
  }

  reset()
  await tick('ready')
  // A person built as the player is, without playing them: for others
  // drawn as the game's own character. The same one when they do play.
  const castOf=(id,model,look)=>build(id,model,look)
  return {lens,get actor(){return actor},get playing(){return playing},swap,cast:castOf,castLater:later,uncast,motor,step,render,reset,summit,state,listen,race:own,web:fiber.dye,
    course,expansion,get routes(){return routes},get t(){return t},get challengeOn(){return own.active},get finished(){return own.finished}}
}

import {Vector3} from 'three'
import {beat} from './game/play.js'
import {perf} from './perf.js'
import {web} from './game/fiber/webs.js'

// Only in the offline capture target. Replay the game's fixed input clock,
// so slow readback never alters footing, swing timing, traffic or sound.
export function study(ctx,game){
  const {motor,lens,state}=game
  const {renderer,camera}=ctx
  let grip=false,jump=false
  // With `sample`, every tick's movement state and the rig's joints, in
  // the figure's own frame, kept until take(): the crowd's poses and
  // stand-ins are made from them (tools/crowd).
  const samples=[],names=['hip','spine_02','spine_03','neck','head','head_end','upperarm_l','lowerarm_l','hand_l','middle_01_l','upperarm_r','lowerarm_r','hand_r','middle_01_r','upperleg_l','lowerleg_l','foot_l','ball_l','upperleg_r','lowerleg_r','foot_r','ball_r']
  const w=new Vector3(),r3=v=>Math.round(v*1000)/1000,r4=v=>Math.round(v*1e4)/1e4
  function snap(){
    const a=motor.action,root=game.actor.root,player=globalThis.rook,bones=player?.bones||[]
    const yaw=root.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw)
    const joints=[]
    for(const n of names){const b=bones.find(b=>b.name===n);if(!b){joints.push(0,0,0);continue}
      b.getWorldPosition(w);w.sub(root.position)
      joints.push(r3(c*w.x-s*w.z),r3(w.y),r3(s*w.x+c*w.z))}
    return {t:r3(game.t),p:motor.position.toArray().map(r3),v:motor.velocity.toArray().map(r3),yaw:r3(motor.yaw),ry:r3(yaw),
      mode:a.mode,move:a.move,hand:a.hand,anchor:a.anchor?a.anchor.toArray().map(r3):null,dive:!!a.dive,run:r3(motor.runSpeed),
      wall:a.wall?a.wall.toArray().map(r3):null,joints}
  }
  function draw(frame={}){
    const {reset,input={},steps=1,ticks,paint,night,warp}=frame
    if(frame.width&&frame.height)ctx.resize(frame.width,frame.height)
    if(paint!=null)state.paint=!!paint
    if(night!=null)state.night=!!night
    // An outfit or rope color by id, to compare them on the same frame.
    if(frame.outfit)game.actor.wear(frame.outfit)
    if(frame.web)game.web(web(frame.web))
    if(reset){
      grip=jump=false
      game.reset(frame)
    }
    // Move the body without restarting the scene, to test a race ring by ring.
    if(warp){
      motor.position.fromArray(warp)
      motor.velocity.fromArray(frame.velocity||[0,0,0])
    }
    const sound=[]
    const n=ticks?.length??steps
    for(let i=0;i<n;i++){
      const r=ticks?ticks[i]:input
      const move={x:0,y:0,...r,grip:!!r.grip,jump:!!r.jump,
        gripDown:r.grip&&!grip,gripUp:!r.grip&&grip,jumpDown:r.jump&&!jump}
      grip=move.grip
      jump=move.jump
      game.step(move,r)
      if(frame.sample)samples.push(snap())
      if(frame.sound)sound.push(game.listen())
    }
    // A blind frame steps the game without painting it.
    if(!frame.blind)game.render(n*beat,frame.hide??true)
    const {mode,move,anchor,age,hand,impact,tension,wall}=motor.action
    return {t:game.t,position:motor.position.toArray(),v:motor.velocity.toArray(),
      heading:motor.yaw,mode,move,anchor:anchor?.toArray(),age,hand,impact,tension,wall:wall?.toArray(),
      eye:game.actor.eyes.toArray(),camera:camera.position.toArray(),yaw:lens.yaw,pitch:lens.pitch,
      rise:lens.rise,arm:lens.arm,fov:camera.fov,view:lens.view,viewBlend:lens.viewBlend,near:camera.near,fp:{...lens.fp},frame:renderer.info.render.frame,
      calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,
      textures:renderer.info.memory.textures,reversed:camera.reversedDepth,mark:game.listen().mark,
      race:game.race.state,sound}
  }
  // A map of what a vertical ray meets first, from one height towards
  // another, every `step` metres: the roofs from above, or from the street
  // the underside of a deck. Used to plan race routes.
  function heights(x0,z0,x1,z1,step,from=600,to=-30){
    const a=new Vector3(),b=new Vector3(),rows=[]
    for(let z=z0;z<=z1;z+=step){
      const row=[]
      for(let x=x0;x<=x1;x+=step){
        a.set(x,from,z);b.set(x,to,z)
        const d=motor.cast(a,b,.2,false)
        row.push(+(from+(to-from)*d/Math.abs(to-from)).toFixed(1))
      }
      rows.push(row)
    }
    return rows
  }
  return {draw,heights,ctx,game,perf,take(){const out=samples.slice();samples.length=0;return out}}
}

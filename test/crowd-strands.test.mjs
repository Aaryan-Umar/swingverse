import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector3} from 'three'
import {spool} from '../src/game/fiber.js'

// A drawing surface that keeps how near the line's points come to a place.
function surface(to){
  let nearest=Infinity
  return {begin(){},end(){},point(p){nearest=Math.min(nearest,p.distanceTo(to))},
    get nearest(){return nearest},clear(){nearest=Infinity}}
}
const u={wind:{value:.65},lit:{value:1},night:{value:0}}
const swinging=anchor=>({mode:'swing',age:1,hand:1,anchor,tension:.6,velocity:new Vector3(0,-4,18)})

test('a line first drawn well into a swing is whole at once, with no cast', () => {
  const anchor=new Vector3(3,22,14),wrist=new Vector3(.3,1.4,0)
  const nib=surface(anchor),flicks=[]
  const marks={flick:(a,b,c,kind)=>flicks.push(kind)}
  const action=swinging(anchor)

  // Cast: a tenth of a second on its way, with the marks of a cast.
  const cast=spool(nib,marks,1,{tint:[1,1,1]})
  cast.step(0,1/60,wrist,anchor,action,0,u)
  cast.step(1/60,1/60,wrist,anchor,action,0,u)
  assert.deepEqual(flicks,['cast'])
  assert.ok(nib.nearest>5,'still on its way: '+nib.nearest)

  // Held: at its anchor on the first frame, and nothing is marked.
  nib.clear();flicks.length=0
  const held=spool(nib,marks,1,{tint:[1,1,1]})
  held.hold(0,wrist,anchor,action,0)
  held.step(0,1/60,wrist,anchor,action,0,u)
  assert.deepEqual(flicks,[])
  assert.ok(nib.nearest<.05,'at its anchor: '+nib.nearest)
  // Let go, it winds in as any line does.
  held.step(1/60,1/60,wrist,null,action,0,u)
  assert.deepEqual(flicks,['release'])
})

// How near the points on a crowd's drawing surface come to a place.
function nearest(mesh,to){
  const position=mesh.geometry.getAttribute('position'),p=new Vector3()
  let best=Infinity
  for(let i=0;i<position.count;i++)best=Math.min(best,p.fromBufferAttribute(position,i).distanceTo(to))
  return best
}

test('someone first seen well into a swing holds their line; someone who has just cast is seen casting', async () => {
  const {strands}=await import('../src/crowd/strands.js')
  const anchor=new Vector3(3,22,14)
  const body={wrists:[new Vector3(.3,1.4,0),new Vector3(-.3,1.4,0)],feet:[new Vector3(),new Vector3()],eyes:new Vector3(0,1.7,0)}
  const at=new Vector3()
  const ctx={u:{...u,paint:{value:1}},scene:{add(){}}}
  for(const [age,held] of [[1,true],[.03,false]]){
    const lines=strands(ctx,2),web=lines.make()
    const action={...swinging(anchor),age}
    // As a character is placed: first with no time passed, then a frame on.
    web.step(0,0,body,at,action,0,[1,1,1],0,1)
    web.step(1/60,1/60,body,at,action,0,[1,1,1],0,1)
    lines.flush()
    assert.ok(lines.mesh.visible)
    const gap=nearest(lines.mesh,anchor)
    if(held)assert.ok(gap<.05,'at its anchor: '+gap)
    else assert.ok(gap>5,'on its way: '+gap)
    // Given back and taken again by someone else: nothing is left of it.
    web.reset()
    web.step(2/60,0,body,at,{...action,hand:0,anchor:null},0,[1,1,1],0,1)
    web.step(3/60,1/60,body,at,{...action,hand:0,anchor:null},0,[1,1,1],0,1)
    lines.flush()
    assert.ok(!lines.mesh.visible)
  }
})

test('a moving anchor is followed every frame, never recast or static', () => {
  const anchor=new Vector3(3,22,14),wrist=new Vector3(.3,1.4,0)
  anchor.moving=true
  const nib=surface(anchor),flicks=[]
  const marks={flick:(a,b,c,kind)=>flicks.push(kind)}
  const action=swinging(anchor)
  const held=spool(nib,marks,1,{tint:[1,1,1]})
  held.hold(0,wrist,anchor,action,0)
  for(let i=1;i<=30;i++){
    anchor.x+=.4; anchor.z+=.25 // helicopter cruise, 0.47 m/frame
    nib.clear()
    held.step(i/60,1/60,wrist,anchor,action,0,u)
    assert.ok(nib.nearest<.05,'tip on moving anchor frame '+i+': '+nib.nearest)
  }
  assert.deepEqual(flicks,[],'no recast while following')
})

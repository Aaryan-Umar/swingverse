// The nearest others drawn as the game's own character: the same tailored
// mesh and material as the player, in each one's own person and outfit,
// moved by the same animation as the player's own (player/index.js): the
// same solvers for the legs, the swing, the air, the walls and the
// landings, the same hair and face, driven by what each one is doing as
// the room tells it (trace.js).
//
// What is shared: each person's mesh is built once (the player's own when
// it is the same person), and every character of that person draws the
// same vertex buffers; only the colours differ, one buffer per person and
// outfit; one denim texture per outfit, at a quarter of the player's size;
// the shaders, so one program a person. Each character has its own bones,
// its own animation and material uniforms, and casts no shadow.
//
// A character seen from farther off is drawn with fewer of its triangles:
// the same vertices, and an index thinned off the page's thread when the
// person is first heard (simplify.js). Only those close enough to fill a
// good part of the screen are drawn whole.
//
// Nothing is built while others come and go. The first time a person is
// heard in the room, everything their characters need is made a piece a
// frame: their pattern, the thinner indices, a colour buffer for every
// outfit, the denim of every outfit, and a fixed number of characters
// (`size`, as many as can ever be drawn full at once), each with its
// animation. Their shaders are compiled off the main thread where the
// browser can, and each character is drawn once into a single pixel, so
// its buffers are on the GPU before it is first seen. Only then is the
// person ready. From there a character is taken from the person's pool
// when someone comes near, and given back when they leave: a pool
// character is out of the scene, so it costs nothing a frame.
//
// What a character costs a frame is its animation, so it is solved as often
// as can be seen (`paces`): on every tick of the game up close, exactly as
// the player's own, less often the smaller it stands, and at once when
// what it does changes. Between poses it still moves on every frame,
// whole, along its path; its cloth, hair and face are the shader's and
// never wait. The game itself holds a drawing of the player for two
// frames of film or more (player/cadence.js), so a pose held a frame
// longer on someone across the street is the same picture.
// Only the mesh is in the scene: the bones hang from a root of their own,
// so the renderer does not walk them again, nor send them when they have
// not moved.
//
// Everyone else of a person is one draw of light figures (figure.js): the
// same mesh at its lightest, posed from recorded frames. It is made here
// with the rest of the person, before their characters, so a person is
// seen as soon as it is.
//
// With no characters to make (`size` 0, as on a phone: crowd/index.js) a
// person is their light figures and nothing more: only the lightest index
// is thinned, each outfit's colours are kept for the figure's own vertices
// and the rest let go, and no denim is painted at all: the figures wear
// the outfit's own colour there.
import {Bone,BufferAttribute,BufferGeometry,Float32BufferAttribute,Group,Matrix4,Quaternion,Scene,ShaderMaterial,Skeleton,SkinnedMesh,Sphere,
  Vector2,Vector3,Vector4,WebGLRenderTarget} from 'three'
import {looks} from '../game/look.js'
import {outfit as outfitOf,dress} from '../player/wardrobe.js'
import {applyRaisedHood} from '../player/hood.js'
import {cloth} from '../player/denim.js'
import {movement} from '../player/movement.js'
import {hairSpring} from '../player/hair.js'
import {poseHold} from '../player/cadence.js'
import {director} from '../player/phases.js'
import {figures,lightest,worn} from './figure.js'

// How much of a character is drawn by how tall it stands on screen, in
// pixels: whole from the first height, then a share of its triangles
// within an error, as simplify.js reads them. The error is a share of the
// character's height, and stays under half a pixel at each level's
// tallest. The smaller two give up the open edges of the cloth and hair
// too (`open`): with those held, no level gets under a fifth of the
// triangles, and a character sixty pixels tall has no use for thirty
// thousand.
export const details=[{tall:300},{tall:110,share:.3,error:.003},{tall:60,share:.1,error:.004,open:true},
  {tall:0,share:.04,error:.008,open:true}]
// The game's tick (game/play.js). The player's animation is solved in steps
// of exactly this, so the others' is too: a frame that spans two ticks
// solves two up close, as the game does, and a display quicker than the
// tick solves nothing on the frames between.
export const BEAT=1/60
// How often a character is posed, by the same height: once in so many
// ticks.
export const paces=[{tall:120,every:1},{tall:60,every:2},{tall:0,every:3}]

// The mesh of a character. It is bound to where its bones were last posed,
// and drawn where the character is now (place), so the scene's own pass
// over its matrices has nothing to do.
class Body extends SkinnedMesh{
  updateMatrixWorld(){}
}
// Its bones, sent to the GPU only after a pose.
class Joints extends Skeleton{
  posed=true
  update(){
    if(!this.posed)return
    this.posed=false
    super.update()
  }
}

// The next frame, for spreading the work of a person over frames.
const frame=()=>new Promise(go=>typeof requestAnimationFrame==='function'?requestAnimationFrame(()=>go()):setTimeout(go,16))

// Thins an index in a worker (player/shade-worker.js), made at the first
// job and let go once nothing waits on it. Null where there are no workers.
function thinner(){
  if(typeof Worker==='undefined')return null
  let worker=null,next=0
  const waiting=new Map()
  return (index,position,options)=>{
    worker??=new Worker(new URL('../player/shade-worker.js',import.meta.url),{type:'module'})
    worker.onmessage??=({data})=>{
      waiting.get(data.id)?.(data.index)
      waiting.delete(data.id)
      if(!waiting.size){worker.terminate();worker=null}
    }
    worker.onerror??=()=>{
      for(const done of waiting.values())done(null)
      waiting.clear();worker?.terminate();worker=null
    }
    const id=next++
    const i=new Uint32Array(index),p=new Float32Array(position)
    worker.postMessage({id,index:i,position:p,options},[i.buffer,p.buffer])
    return new Promise(resolve=>waiting.set(id,resolve))
  }
}

// `cast(person)` gives a promise of a person's pattern (player/index.js),
// by their place in looks.person; null if they cannot be drawn. `size` is
// how many characters each person keeps. With a renderer and a camera,
// each person's shaders are compiled and their buffers sent before they
// are ready. `webs` makes each character's lines (strands.js). With
// `stances` (the recorded frames) each person has light figures too, at
// most `light.most` at once, drawn with what `light.ctx` gives of the
// frame. `wait`, `dye` and `thin` stand in for the next frame, the denim
// and the worker in the tests.
export function actors({scene,cast,size=12,renderer=null,camera=null,webs=null,stances=null,light={},wait=frame,dye=cloth,thin=thinner(),
  stand=()=>new WebGLRenderTarget(1,1)}){
  const people=new Map()
  const twills=new Map()
  const all=[],meshes=[],queue=[],lights=[]
  // The two colours of each outfit's trousers, front and back, as the
  // light figures wear them.
  const denim=new Float32Array(looks.outfit.length*6)
  // built: characters made; late: made during play because a pool ran
  // out (none when `size` is right); taken: characters taken from a pool;
  // placed and posed: frames a character was drawn, and those it was posed
  // in; triangles: of one character at each level of detail, for each
  // person.
  // light: the triangles of one light figure, for each person.
  const stats={people:0,built:0,late:0,taken:0,held:0,placed:0,posed:0,buildMs:0,longest:0,triangles:[],light:[]}
  const now=()=>typeof performance==='undefined'?Date.now():performance.now()

  // A person once their pattern has come.
  function prepare(p){
    const parents=p.bones.map(b=>p.bones.indexOf(b.parent))
    const hang={position:new Vector3(),quaternion:new Quaternion(),scale:new Vector3()}
    p.hang.decompose(hang.position,hang.quaternion,hang.scale)
    const exits=p.exits.map(side=>side.map(({point,bone,weight})=>({point,index:p.bones.indexOf(bone),weight})))
    return {...p,parents,hang,seat:p.hang,exits,pigments:new Map(),free:[],levels:null}
  }

  // Each person in turn, the first time they are wanted.
  function entry(person){
    let e=people.get(person)
    if(!e){
      let finish
      people.set(person,e={person,state:'idle',p:null,done:new Promise(go=>finish=go),finish})
    }
    return e
  }
  function want(person){
    const e=entry(person)
    if(e.state!=='idle')return
    e.state='queued'
    queue.push(e)
    if(queue.length===1)run()
  }
  async function run(){
    while(queue.length&&!ended){
      const e=queue[0]
      try{await warm(e)}catch{e.state='failed'}
      if(ended)break
      // Anyone whose model cannot come is drawn as Rook.
      if(e.state==='failed'&&e.person!==0)want(0)
      queue.shift()
      e.finish()
    }
    target?.dispose();target=null
  }
  // The person drawn for this place in looks.person, asked for the first
  // time it is wanted.
  function resolve(person){
    want(person)
    const e=people.get(person)
    if(e.state==='failed'&&person!==0)return resolve(0)
    return e
  }
  const ready=person=>resolve(person).state==='ready'
  // A person's light figures, once they are made; null until then.
  const figure=person=>resolve(person).light??null
  // Asks for a person and resolves once they are made, or cannot be.
  const made=person=>{want(person);return entry(person).done}

  // A person's pattern, indices, colours, denim and characters, a piece a
  // frame.
  async function warm(e){
    e.state='loading'
    const p=await cast(e.person)
    if(!p||ended){e.state='failed';return}
    await wait()
    const P=timed(()=>prepare(p))
    P.levels=await levels(P)
    // The figure's own vertices, and each outfit's colours of only those.
    let cut=null,tones=null
    if(!size&&stances){
      await wait()
      try{cut=timed(()=>lightest(P.mesh.geometry,P.levels.index.array,P.levels.ranges.at(-1)))}catch{}
      tones=[]
    }
    for(let o=0;o<looks.outfit.length;o++){
      await wait()
      if(!size){
        if(cut)tones.push(timed(()=>worn(cut.kept,colours(P,o))))
        plain(o)
        continue
      }
      timed(()=>pigment(P,o))
      if(!twills.has(keyOf(o))){await wait();await twill(o)}
    }
    if(stances&&(size||cut)){
      await wait()
      let made=null
      try{
        made=timed(()=>figures(light.ctx??{},P,{pigments:tones??looks.outfit.map((_,o)=>pigment(P,o)),denim,stances,
          limit:light.most??50,cut}))
      }catch{}
      if(made){
        await upload(P,[made])
        made.mesh.visible=false
        scene.add(made.mesh)
        lights.push(made);meshes.push(made.mesh)
        stats.light.push(made.triangles)
        e.light=made
      }
    }
    for(let i=0;i<size;i++){
      await wait()
      if(ended)return
      P.free.push(timed(()=>make(P,i%looks.outfit.length)))
    }
    await upload(P)
    e.p=P;e.state='ready'
    stats.people++
  }
  function timed(work){
    const t0=now(),result=work(),took=now()-t0
    stats.buildMs+=took
    if(took>stats.longest)stats.longest=took
    return result
  }

  // One index for every level of detail, end to end, and where each
  // begins. A level that cannot be made is drawn as the one before.
  async function levels(P){
    const source=P.mesh.geometry.index,whole=source.array
    const ranges=[{start:0,count:whole.length}],parts=[whole]
    let total=whole.length
    // Light figures alone draw only the lightest.
    if(!size){
      let lighter=null
      if(thin){
        try{lighter=await thin(whole,P.mesh.geometry.getAttribute('position').array,details.at(-1))}catch{}
      }
      const made=lighter?.length>0&&lighter.length<whole.length
      if(made)ranges.push({start:0,count:lighter.length})
      stats.triangles.push(ranges.map(r=>r.count/3))
      return {index:made?new BufferAttribute(lighter,1):source,ranges}
    }
    for(const options of details.slice(1)){
      let lighter=null
      if(thin){
        try{lighter=await thin(whole,P.mesh.geometry.getAttribute('position').array,options)}catch{}
      }
      const before=ranges[ranges.length-1]
      if(!lighter?.length||lighter.length>=before.count){ranges.push(before);continue}
      ranges.push({start:total,count:lighter.length})
      parts.push(lighter)
      total+=lighter.length
    }
    stats.triangles.push(ranges.map(r=>r.count/3))
    if(parts.length===1)return {index:source,ranges}
    await wait()
    return timed(()=>{
      const joined=new whole.constructor(total)
      let at=0
      for(const part of parts){joined.set(part,at);at+=part.length}
      return {index:new BufferAttribute(joined,1),ranges}
    })
  }

  // Compile a person's characters' shaders, then draw them into a single
  // pixel, in every outfit: their programs, index, colour buffers, denim
  // and bones reach the GPU now rather than when someone first comes near.
  // They are drawn into a target in the frame's own form (render/finish.js),
  // so the programs made, and what the GPU builds for them, are the ones
  // the frame will use.
  let target=null
  async function upload(P,figures=null){
    const list=figures??P.free
    if(!renderer||!camera||!list.length)return
    target??=stand()
    const pass=new Scene()
    for(const a of list)pass.add(a.mesh)
    // Light figures: one of them, in the first frame.
    if(figures)for(const f of figures){f.mesh.visible=true;f.mesh.geometry.instanceCount=1}
    const active=renderer.getRenderTarget()
    let compiled
    light.ctx?.act?.('others')
    try{
      renderer.setRenderTarget(target)
      compiled=renderer.compileAsync(pass,camera,scene)
    }finally{renderer.setRenderTarget(active)}
    try{await compiled}catch{}
    // A pool smaller than the wardrobe wears it over a few frames.
    const outfits=figures?1:looks.outfit.length
    for(let first=0;first<outfits;first+=list.length){
      await wait()
      if(!figures)list.forEach((a,i)=>wear(a,(first+i)%outfits))
      const before=renderer.getRenderTarget()
      try{
        renderer.setRenderTarget(target)
        renderer.render(pass,camera)
      }finally{renderer.setRenderTarget(before)}
    }
    for(const a of list)pass.remove(a.mesh)
    if(figures)for(const f of figures)f.mesh.geometry.instanceCount=0
  }

  // The colours of one outfit on one person: the one buffer of a
  // character's that is not the person's own.
  function colours(P,o){
    const array=Float32Array.from(P.cut)
    const set=outfitOf(looks.outfit[o])
    dress(array,P.cut,P.parts,set,P.mesh.geometry.getAttribute('position').array)
    // The raised shell is always cut now (player/hood.js); others in
    // the city wear it down, except a hooded suit, which keeps its own.
    applyRaisedHood(array,P.cut,P.parts,set,false)
    if(P.accent && !set?.suit)for(const i of P.accent.at)array.set(P.accent.own,i)
    return array
  }
  function pigment(P,o){
    let made=P.pigments.get(o)
    if(made)return made
    made=new Float32BufferAttribute(colours(P,o),4)
    P.pigments.set(o,made)
    return made
  }
  const keyOf=o=>outfitOf(looks.outfit[o])?.trousers??-1
  // An outfit's trousers as its own colour, both sides: no cloth is made.
  function plain(o){
    const hex=outfitOf(looks.outfit[o])?.trousers??0x33405c
    for(let side=0;side<2;side++)denim.set([(hex>>16&255)/255,(hex>>8&255)/255,(hex&255)/255],o*6+side*3)
  }
  // An outfit's denim, painted over a few frames (denim.js); the colours of
  // its two halves are read once it is.
  // Worn before it is (wear), it is painted at once, as it always was.
  async function twill(o){
    const key=keyOf(o),set=outfitOf(looks.outfit[o])
    if(!twills.has(key)){
      const made=await dye(set,256,wait)
      if(!twills.has(key))keep(key,made,set)
    }
    return twills.get(key)
  }
  function twillNow(o){
    const key=keyOf(o)
    if(!twills.has(key)){const set=outfitOf(looks.outfit[o]);keep(key,dye(set),set)}
    return twills.get(key)
  }
  function keep(key,made,set){
    twills.set(key,made)
    const two=timed(()=>shades(made,set))
    looks.outfit.forEach((_,other)=>{if(keyOf(other)===key)denim.set(two,other*6)})
  }
  // The colour of each half of a denim, the front of the leg and the
  // back; the outfit's own where the cloth cannot be read.
  function shades(texture,set){
    const out=[]
    try{
      const canvas=texture.image,w=canvas.width>>1,h=canvas.height
      const g=canvas.getContext('2d',{willReadFrequently:true})
      for(let side=0;side<2;side++){
        const pixels=g.getImageData(side*w,0,w,h).data
        let r=0,gr=0,b=0
        for(let i=0;i<pixels.length;i+=4){r+=pixels[i];gr+=pixels[i+1];b+=pixels[i+2]}
        const n=pixels.length/4*255
        out.push(r/n,gr/n,b/n)
      }
    }catch{
      const hex=set?.trousers??0x33405c
      out.length=0
      for(let side=0;side<2;side++)out.push((hex>>16&255)/255,(hex>>8&255)/255,(hex&255)/255)
    }
    return out
  }

  function make(P,o){
    // The root the animation moves, as the player's own; it has no parent.
    const group=new Group(),frame=new Group()
    frame.position.copy(P.hang.position);frame.quaternion.copy(P.hang.quaternion);frame.scale.copy(P.hang.scale)
    group.add(frame)
    // The animation turns a bone by its quaternion and reads nothing else
    // of it, so its Euler angles are not kept in step with it: a quarter
    // of what a pose costs.
    const still=()=>{}
    const bones=P.bones.map(b=>{const n=new Bone();n.name=b.name;n.quaternion._onChange(still);return n})
    bones.forEach((b,i)=>(P.parents[i]<0?frame:bones[P.parents[i]]).add(b))
    const m=P.mesh.material,u=v=>({value:v})
    // The person's uniforms, and this character's own: its face, its hair,
    // its cloth in the wind, and its own time, so no two blink together.
    const uniforms={...m.uniforms,time:u(0),twill:u(null),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),
      flow:u(new Vector3()),curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0)),fpBody:u(0)}
    const material=new ShaderMaterial({name:m.name,uniforms,side:m.side,defines:{...m.defines},
      vertexShader:m.vertexShader,fragmentShader:m.fragmentShader})
    // Its own geometry of the person's buffers: the colours and the part
    // of the index drawn change with the outfit and the distance.
    const source=P.mesh.geometry,geometry=new BufferGeometry()
    for(const [name,attribute] of Object.entries(source.attributes))if(name!=='pigment')geometry.setAttribute(name,attribute)
    geometry.setIndex(P.levels.index)
    geometry.boundingSphere=source.boundingSphere
    const mesh=new Body(geometry,material)
    mesh.name='Crowd character'
    mesh.frustumCulled=false
    mesh.matrixAutoUpdate=false
    // The renderer asks a skinned mesh for its bounds to sort it, and
    // without them skins every vertex on the CPU to find them. The rest
    // pose's serve.
    mesh.boundingSphere=source.boundingSphere?.clone()??new Sphere()
    // The animation sets the bones at rest (movement.js) before they are
    // bound.
    const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:P.bind}
    const animate=movement({table,root:group,uniforms,feet,eyes})
    group.updateMatrixWorld(true)
    const joints=new Joints(bones,P.mesh.skeleton.boneInverses)
    mesh.bind(joints,new Matrix4())
    const points=()=>[new Vector3(),new Vector3()]
    const a={group,mesh,bones,joints,uniforms,P,outfit:-1,level:-1,slot:null,fresh:true,
      // Each a little out of step with the others.
      shift:all.length*7.3%22.8,
      animate,follow:hairSpring(table,group),hold:poseHold(bones),direct:director(),
      feet,eyes,draft:new Vector3(),web:webs?.make()??null,
      // Since the last pose: the time owed to the animation, the ticks
      // the next waits beyond its pace, and what was being done.
      owed:0,lag:0,mode:'',hand:0,anchor:null,move:null,loose:true,
      // The wrists and feet as posed, in the character's own frame, and
      // where they are now: what its lines are drawn from.
      own:{wrists:points(),feet:points()},now:{wrists:points(),feet:points()},wrists:null}
    a.wrists=a.now.wrists
    wear(a,o)
    detail(a,0)
    all.push(a);meshes.push(mesh)
    stats.built++
    return a
  }
  function wear(a,o){
    if(a.outfit===o)return
    a.mesh.geometry.setAttribute('pigment',pigment(a.P,o))
    a.uniforms.twill.value=twillNow(o)
    a.outfit=o
  }
  function detail(a,level){
    if(a.level===level)return
    const {start,count}=a.P.levels.ranges[level]
    a.mesh.geometry.setDrawRange(start,count)
    a.level=level
  }

  // A character for this slot, in its person and outfit, from the person's
  // pool.
  function take(s){
    const e=resolve(s.person)
    if(e.state!=='ready')return null
    const P=e.p
    let a=s.actor
    if(a&&a.P!==P){free(s);a=null}
    if(!a){
      // The pool holds as many as can be drawn full; only a larger number
      // than it was made for builds one here, and none where none is made
      // for anyone.
      a=P.free.pop()
      if(!a&&!size)return null
      if(!a){a=make(P,s.outfit);stats.late++}
      a.slot=s;s.actor=a
      a.fresh=true
      a.web?.reset()
      scene.add(a.mesh)
      stats.taken++;stats.held++
    }
    wear(a,s.outfit)
    return a
  }
  function free(s){
    const a=s.actor
    if(!a)return
    a.mesh.removeFromParent()
    a.slot=null;s.actor=null
    a.P.free.push(a)
    stats.held--
  }

  // Move a slot's character for this frame, as the game moves the player
  // (player/index.js): `s` gives where they are (x, y, z, yaw), what they
  // are doing (action, as the motor's own) and how fast they go on foot
  // (pace); `t` and `dt` the crowd's clock; `tall` how many pixels they
  // stand on screen; `tint` the colour of their line.
  const up=new Vector3(0,1,0),where=new Vector3()
  let turn=0
  function place(s,t,dt,tall=Infinity,tint=null){
    const a=take(s)
    if(!a)return null
    const {group,mesh,uniforms}=a,raw=s.action
    const reset=a.fresh
    a.fresh=false
    let level=0
    while(level<details.length-1&&tall<details[level].tall)level++
    // A level is left only a little past where it is entered.
    if(a.level>=0&&level===a.level+1&&tall>details[a.level].tall*.9)level=a.level
    detail(a,level)
    group.position.set(s.x,s.y,s.z)
    group.rotation.y=s.yaw
    t+=a.shift
    a.owed+=dt
    stats.placed++
    // The whole ticks owed: a frame a little short of one counts as one.
    const beats=Math.floor(a.owed/BEAT+.25)
    // A new pose when one is due, and at once when they catch, let go,
    // land, leave the ground or begin a move: those show on their own
    // frame.
    const turned=raw.mode!==a.mode||raw.hand!==a.hand||raw.anchor!==a.anchor||raw.move!==a.move||(raw.hoist==null)!==a.loose
    let pace=0
    while(pace<paces.length-1&&tall<paces[pace].tall)pace++
    const every=paces[pace].every
    if(reset||(beats>0&&(turned||beats>=every+a.lag))){
      // Those who came together are posed on different frames.
      a.lag=reset?turn++%every:0
      if(reset)solve(a,s,t,BEAT,true)
      else if(every===1&&beats===2){solve(a,s,t-BEAT,BEAT,false);solve(a,s,t,BEAT,false)}
      else solve(a,s,t,Math.min(beats,8)*BEAT,false)
      bind(a)
      a.owed=reset?0:a.owed-beats*BEAT
      a.mode=raw.mode;a.hand=raw.hand;a.anchor=raw.anchor;a.move=raw.move;a.loose=raw.hoist==null
    }else{
      // As posed, where they are now.
      group.updateMatrix()
      mesh.matrixWorld.copy(group.matrix)
      uniforms.time.value=t
      for(let i=0;i<2;i++){
        a.now.wrists[i].copy(a.own.wrists[i]).applyMatrix4(group.matrix)
        a.now.feet[i].copy(a.own.feet[i]).applyMatrix4(group.matrix)
      }
    }
    a.draft.lerp(raw.velocity,reset?1:1-Math.exp(-dt*13))
    uniforms.flow.value.copy(a.draft).applyAxisAngle(up,-group.rotation.y)
    // Their lines on every frame, from where the wrists are now.
    if(a.web&&tint)a.web.step(t,reset?0:dt,a.now,group.position,raw,s.yaw,tint,a.hold.pace?.peak??0,webs.fine[level])
    return a
  }
  // The player's own frame (player/index.js), over `dt`.
  function solve(a,s,t,dt,reset){
    const {group,uniforms,feet}=a
    const action=a.direct(s.action,dt,reset)
    a.hold.restore()
    a.animate(t,dt,s.pace,reset,action)
    a.follow(dt,reset,uniforms.curlLag.value)
    if(a.hold.apply(t,dt,reset,action,feet.stunt))group.updateMatrixWorld(true)
    feet.stroke=0
  }
  // The mesh is bound where its bones now are, until the next pose.
  function bind(a){
    const {group,mesh,feet,own,now}=a
    mesh.matrixWorld.copy(group.matrixWorld)
    mesh.bindMatrixInverse.copy(group.matrixWorld).invert()
    a.joints.posed=true
    const exits=a.P.exits
    for(let i=0;i<2;i++){
      const wrist=now.wrists[i].setScalar(0)
      for(const {point,index,weight} of exits[i])wrist.addScaledVector(where.copy(point).applyMatrix4(a.bones[index].matrixWorld),weight)
      own.wrists[i].copy(wrist).applyMatrix4(mesh.bindMatrixInverse)
      own.feet[i].copy(now.feet[i].copy(feet[i])).applyMatrix4(mesh.bindMatrixInverse)
    }
    stats.posed++
  }
  // Everything made, let go: off the scene and out of the GPU. Nothing is
  // made after, and a person on the way is dropped as they come.
  let ended=false
  function dispose(){
    ended=true
    queue.length=0
    for(const a of all){
      a.mesh.removeFromParent()
      a.mesh.material.dispose()
      a.joints.dispose()
      // Only what is the crowd's own: the rest of the buffers are the
      // person's as the game built them (player/index.js), which the
      // player may be drawn with.
      const {geometry}=a.mesh,source=a.P.mesh.geometry
      for(const [name,attribute] of Object.entries(geometry.attributes))
        if(source.attributes[name]===attribute)geometry.deleteAttribute(name)
      if(geometry.index===source.index)geometry.setIndex(null)
      geometry.dispose()
      if(a.slot){a.slot.actor=null;a.slot=null}
    }
    for(const f of lights){f.mesh.removeFromParent();f.dispose()}
    for(const texture of twills.values())texture?.dispose?.()
    for(const e of people.values())if(e.p){e.p.free.length=0;e.p=null}
    target?.dispose();target=null
    all.length=meshes.length=lights.length=0
    twills.clear();people.clear()
    stats.held=0
  }
  return {want,ready,figure,made,lights,place,free,stats,all,meshes,dispose,get count(){return stats.held}}
}

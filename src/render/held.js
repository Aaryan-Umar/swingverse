// What the page has asked the graphics card to hold, in bytes. No browser
// tells a page this, and renderer.info.memory counts geometries and
// textures, not their size. So the calls that give a buffer, a texture or a
// renderbuffer its size, and those that delete one, are wrapped on the
// context, and what they ask for is kept as three running totals:
//   buffers        bufferData, by the buffer bound to its target
//   textures       texStorage2D and 3D with every level, and texImage2D and
//                  3D given a size, level by level (the renderer makes the
//                  colour of a render target that way)
//   renderbuffers  renderbufferStorage, and Multisample times its samples
// Only those calls are wrapped: no draw, no bind, and no call that fills
// what is already there. A frame that makes and deletes nothing runs none
// of this, and a call that does asks the browser once which object is
// bound, which it answers from its own record.
//
// It is what was asked for, so the least the card can hold. Not in it: the
// canvas's own buffers, programs and vertex arrays, whatever a driver adds
// (padding, copies of its own), and what was made before the count began
// (the renderer's four one-pixel textures). A size that cannot be told is
// left out and counted in `unknown`, never guessed: a format off the table
// below, a texture made from a picture or a video, compressed and copied
// textures. The renderer here makes none of these. Multisampling through
// WEBGL_multisampled_render_to_texture is not seen at all.
//
// A lost context holds nothing: the totals go back to zero.

// Bytes a texel takes, by the sized formats the game's textures and render
// targets come to: R8, RG8, RGBA8, SRGB8_ALPHA8, RGBA16F, RGBA32F, RGBA32UI,
// and the depths of 16 bits, 24 and 32F.
const texel={0x8229:1,0x822B:2,0x8058:4,0x8C43:4,0x881A:8,0x8814:16,0x8D70:16,0x81A5:2,0x81A6:4,0x8CAC:4}
// Where the object bound to each target is read: the buffers, the textures
// (2D, cube, 3D, array) and the renderbuffer.
const binding={0x8892:0x8894,0x8893:0x8895,0x8A11:0x8A28,0x88EB:0x88ED,0x88EC:0x88EF,0x8F36:0x8F36,0x8F37:0x8F37,0x8C8E:0x8C8F,
  0x0DE1:0x8069,0x8513:0x8514,0x806F:0x806A,0x8C1A:0x8C1D,0x8D41:0x8CA7}
const cube=0x8513,volume=0x806F,renderbuffer=0x8D41
const counted=new WeakMap()

// gl: a WebGL 2 context. Returns what to call for the totals so far:
//   {buffers, textures, renderbuffers, total}  bytes
//   unknown   the calls whose size could not be told
//   calls     every wrapped call so far
// A context is wrapped once, and asked again gives the same count.
export function held(gl){
  if(counted.has(gl))return counted.get(gl)
  const sum={buffers:0,textures:0,renderbuffers:0,unknown:0}
  // Each object's bytes, and a texture's by level where it was given them
  // one at a time.
  let sizes=new WeakMap(),levels=new WeakMap(),calls=0
  const zero=()=>{
    sizes=new WeakMap()
    levels=new WeakMap()
    sum.buffers=sum.textures=sum.renderbuffers=sum.unknown=0
  }
  // The face of a cube is its cube's. A lost context has nothing bound.
  const bound=target=>{
    const name=binding[target>=0x8515&&target<=0x851A?cube:target]
    return name?gl.getParameter(name):null
  }
  const set=(kind,object,bytes)=>{
    if(!object)return
    sum[kind]+=bytes-(sizes.get(object)??0)
    sizes.set(object,bytes)
  }
  const wrap=(name,note)=>{
    const call=gl[name]
    if(typeof call!=='function')return
    gl[name]=function(...a){
      calls++
      try{note(...a)}catch{/* The count is never in the call's way. */}
      return call.apply(gl,a)
    }
  }
  const unknown=()=>{sum.unknown++}
  wrap('bufferData',(target,data,usage,from=0,length=0)=>{
    const each=data?.BYTES_PER_ELEMENT??1
    set('buffers',bound(target),typeof data==='number'?data:!data?0:length?length*each:data.byteLength-from*each)
  })
  // Every level is made at once; a cube's six faces, and a volume that
  // thins in depth too.
  const storage=(target,count,format,w,h,d=1)=>{
    const px=texel[format]
    if(!px)return unknown()
    let texels=0
    for(let l=0;l<count;l++)texels+=Math.max(1,w>>l)*Math.max(1,h>>l)*(target===volume?Math.max(1,d>>l):d)
    set('textures',bound(target),texels*px*(target===cube?6:1))
  }
  wrap('texStorage2D',storage)
  wrap('texStorage3D',storage)
  // One level of one face; given again, it takes the place of the last.
  const image=(target,level,format,w,h,d)=>{
    const px=texel[format],texture=bound(target)
    if(!px)return unknown()
    if(!texture)return
    const made=levels.get(texture)??levels.set(texture,new Map()).get(texture),key=target*32+level,bytes=w*h*d*px
    set('textures',texture,(sizes.get(texture)??0)+bytes-(made.get(key)??0))
    made.set(key,bytes)
  }
  // With fewer than nine arguments the size is its picture's.
  wrap('texImage2D',(...a)=>a.length<9?unknown():image(a[0],a[1],a[2],a[3],a[4],1))
  wrap('texImage3D',image)
  const compressed=(target,level,format,w,h,...rest)=>{
    const data=rest.find(x=>x?.byteLength!==undefined)
    if(!data)return unknown()
    const texture=bound(target);if(!texture)return
    const made=levels.get(texture)??levels.set(texture,new Map()).get(texture),key=target*32+level
    set('textures',texture,(sizes.get(texture)??0)+data.byteLength-(made.get(key)??0))
    made.set(key,data.byteLength)
  }
  wrap('compressedTexImage2D',compressed)
  wrap('compressedTexImage3D',(t,l,f,w,h,d,...r)=>compressed(t,l,f,w,h,...r))
  wrap('copyTexImage2D',unknown)
  const store=(samples,format,w,h)=>{
    const px=texel[format]
    if(!px)return unknown()
    set('renderbuffers',bound(renderbuffer),w*h*px*Math.max(1,samples))
  }
  wrap('renderbufferStorage',(target,format,w,h)=>store(1,format,w,h))
  wrap('renderbufferStorageMultisample',(target,samples,format,w,h)=>store(samples,format,w,h))
  for(const [name,kind] of [['deleteBuffer','buffers'],['deleteTexture','textures'],['deleteRenderbuffer','renderbuffers']])
    wrap(name,object=>{
      if(!object||!sizes.has(object))return
      sum[kind]-=sizes.get(object)
      sizes.delete(object)
    })
  gl.canvas?.addEventListener?.('webglcontextlost',zero)
  const read=()=>{
    if(gl.isContextLost?.())zero()
    return {...sum,total:sum.buffers+sum.textures+sum.renderbuffers,calls}
  }
  counted.set(gl,read)
  return read
}

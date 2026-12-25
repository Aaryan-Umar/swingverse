import test from 'node:test'
import assert from 'node:assert/strict'
import {held} from '../src/render/held.js'

const ARRAY=0x8892,ELEMENTS=0x8893,UNIFORMS=0x8A11,FLAT=0x0DE1,CUBE=0x8513,FACE=0x8515,VOLUME=0x806F,LAYERS=0x8C1A,
  RENDERBUFFER=0x8D41,R8=0x8229,RG8=0x822B,RGBA8=0x8058,SRGBA8=0x8C43,RGBA16F=0x881A,RGBA32F=0x8814,RGBA32UI=0x8D70,
  DEPTH16=0x81A5,DEPTH24=0x81A6,DEPTH32F=0x8CAC,RGBA=0x1908,BYTE=0x1401,MB=1048576
const bindings={[ARRAY]:0x8894,[ELEMENTS]:0x8895,[UNIFORMS]:0x8A28,[FLAT]:0x8069,[CUBE]:0x8514,[VOLUME]:0x806A,[LAYERS]:0x8C1D,
  [RENDERBUFFER]:0x8CA7}

// A context that keeps what is bound and counts what reaches it. It answers
// only the bindings, and throws at any other question.
function context(){
  const bound=new Map(),reached={},heard=new Map()
  const gl={lost:false,reached,
    canvas:{addEventListener:(name,fn)=>heard.set(name,fn)},
    lose(){gl.lost=true;bound.clear();heard.get('webglcontextlost')?.()},
    isContextLost:()=>gl.lost,
    getParameter(name){
      if(!Object.values(bindings).includes(name))throw Error('asked for '+name)
      return gl.lost?null:bound.get(name)??null
    },
    drawElements(){reached.drawElements=(reached.drawElements??0)+1},
    bufferSubData(){reached.bufferSubData=(reached.bufferSubData??0)+1},
    texSubImage2D(){reached.texSubImage2D=(reached.texSubImage2D??0)+1}}
  for(const name of ['bindBuffer','bindTexture','bindRenderbuffer'])gl[name]=(target,object)=>bound.set(bindings[target],object)
  for(const name of ['bufferData','texStorage2D','texStorage3D','texImage2D','texImage3D','compressedTexImage2D','compressedTexImage3D',
    'copyTexImage2D','renderbufferStorage','renderbufferStorageMultisample','deleteBuffer','deleteTexture','deleteRenderbuffer'])
    gl[name]=function(...a){
      assert.equal(this,gl,name)
      ;(reached[name]??=[]).push(a)
      return name
    }
  return gl
}
const bytes=read=>{const {buffers,textures,renderbuffers}=read();return [buffers,textures,renderbuffers]}

test('buffers count by the one bound, in each form their size is given, and stop when deleted',()=>{
  const gl=context(),read=held(gl),a={},b={},c={}
  assert.deepEqual(read(),{buffers:0,textures:0,renderbuffers:0,unknown:0,total:0,calls:0})
  gl.bindBuffer(ARRAY,a)
  assert.equal(gl.bufferData(ARRAY,new Float32Array(300),0x88E4),'bufferData','The call goes through as it was')
  assert.deepEqual(gl.reached.bufferData[0].length,3)
  gl.bindBuffer(ELEMENTS,b)
  gl.bufferData(ELEMENTS,new Uint16Array(90),0x88E4)
  gl.bindBuffer(UNIFORMS,c)
  gl.bufferData(UNIFORMS,256,0x88E8)
  assert.deepEqual(bytes(read),[1200+180+256,0,0])
  // Given again, a buffer is its new size, not both.
  gl.bindBuffer(ARRAY,a)
  gl.bufferData(ARRAY,new Float32Array(1000).buffer,0x88E4)
  assert.equal(read().buffers,4000+180+256)
  gl.bufferData(ARRAY,new Uint16Array(100),0x88E4,10)
  assert.equal(read().buffers,180+180+256,'From an offset to the end')
  gl.bufferData(ARRAY,new Uint16Array(100),0x88E4,10,20)
  assert.equal(read().buffers,40+180+256,'A length of its own')
  gl.bufferData(ARRAY,new DataView(new ArrayBuffer(64)),0x88E4)
  assert.equal(read().buffers,64+180+256)
  gl.bufferData(ARRAY,null,0x88E4)
  assert.equal(read().buffers,180+256)
  // Nothing bound: nothing to count, and the call still goes through.
  gl.bindBuffer(ARRAY,null)
  gl.bufferData(ARRAY,new Float32Array(8),0x88E4)
  gl.bufferData(0x1234,new Float32Array(8),0x88E4)
  assert.equal(read().buffers,180+256)
  assert.equal(gl.reached.bufferData.length,10)
  gl.deleteBuffer(b)
  gl.deleteBuffer(b)
  gl.deleteBuffer(null)
  gl.deleteBuffer({})
  assert.deepEqual(read(),{buffers:256,textures:0,renderbuffers:0,unknown:0,total:256,calls:14})
  assert.equal(gl.reached.deleteBuffer.length,4)
})

test('textures count every level of their storage, and each level given a size',()=>{
  const gl=context(),read=held(gl),flat={},stack={},cloud={},sky={},target={},depth={}
  gl.bindTexture(FLAT,flat)
  gl.texStorage2D(FLAT,1,SRGBA8,512,256)
  assert.equal(read().textures,512*256*4)
  // All the levels of 8 by 4: 32, 8, 2 and 1 texels.
  gl.texStorage2D(FLAT,4,RG8,8,4)
  assert.equal(read().textures,43*2)
  gl.bindTexture(LAYERS,stack)
  gl.texStorage3D(LAYERS,3,RGBA8,4,4,5)
  gl.bindTexture(VOLUME,cloud)
  gl.texStorage3D(VOLUME,3,R8,4,4,4)
  assert.equal(read().textures,86+(16+4+1)*5*4+(64+8+1),'Layers stay as many; a volume thins')
  gl.bindTexture(CUBE,sky)
  gl.texStorage2D(CUBE,2,RGBA16F,2,2)
  assert.equal(read().textures,86+420+73+6*5*8)
  gl.deleteTexture(stack)
  gl.deleteTexture(cloud)
  gl.deleteTexture(sky)
  gl.deleteTexture(flat)
  assert.equal(read().textures,0)
  // A render target's colour, made again at another size, and its depth.
  gl.bindTexture(FLAT,target)
  gl.texImage2D(FLAT,0,RGBA16F,640,360,0,RGBA,0x140B,null)
  gl.bindTexture(FLAT,depth)
  gl.texStorage2D(FLAT,1,DEPTH32F,640,360)
  assert.equal(read().textures,640*360*12)
  gl.bindTexture(FLAT,target)
  gl.texImage2D(FLAT,0,RGBA16F,320,180,0,RGBA,0x140B,null)
  gl.texImage2D(FLAT,1,RGBA16F,160,90,0,RGBA,0x140B,null)
  assert.equal(read().textures,(320*180+160*90)*8+640*360*4)
  gl.bindTexture(LAYERS,stack)
  gl.texImage3D(LAYERS,0,RGBA32F,4,4,3,0,RGBA,0x1406,null)
  gl.bindTexture(CUBE,sky)
  for(let face=0;face<6;face++)gl.texImage2D(FACE+face,0,RGBA32UI,2,2,0,0x8D99,0x1405,null)
  gl.texImage2D(FACE,0,RGBA32UI,1,1,0,0x8D99,0x1405,null)
  assert.equal(read().textures,(320*180+160*90)*8+640*360*4+48*16+(5*4+1)*16)
  gl.deleteTexture(target)
  gl.deleteTexture(depth)
  gl.deleteTexture(stack)
  assert.equal(read().textures,21*16)
  assert.equal(read().unknown,0)
})

test('renderbuffers count their samples, and a size that cannot be told is counted as unknown, not guessed',()=>{
  const gl=context(),read=held(gl),colour={},depth={},texture={}
  gl.bindRenderbuffer(RENDERBUFFER,colour)
  gl.renderbufferStorageMultisample(RENDERBUFFER,4,RGBA16F,100,50)
  gl.bindRenderbuffer(RENDERBUFFER,depth)
  gl.renderbufferStorage(RENDERBUFFER,DEPTH24,100,50)
  assert.deepEqual(bytes(read),[0,0,100*50*8*4+100*50*4])
  gl.renderbufferStorageMultisample(RENDERBUFFER,0,DEPTH16,100,50)
  assert.equal(read().renderbuffers,100*50*8*4+100*50*2)
  gl.deleteRenderbuffer(colour)
  assert.equal(read().renderbuffers,100*50*2)
  // Off the table, from a picture or copied; compressed counts by data length.
  gl.renderbufferStorage(RENDERBUFFER,0x88F0,100,50)
  gl.bindTexture(FLAT,texture)
  gl.texStorage2D(FLAT,1,0x8051,64,64)
  gl.texImage2D(FLAT,0,RGBA,64,64,0,RGBA,BYTE,null)
  gl.texImage2D(FLAT,0,RGBA8,RGBA,BYTE,{width:64,height:64})
  gl.texImage3D(LAYERS,0,0x8051,4,4,4,0,0x1907,BYTE,null)
  gl.compressedTexImage2D(FLAT,0,0x93B0,64,64,0,new Uint8Array(4096))
  gl.compressedTexImage3D(LAYERS,0,0x93B0,64,64,2,0,new Uint8Array(8192))
  gl.copyTexImage2D(FLAT,0,RGBA8,0,0,64,64,0)
  const now=read()
  assert.deepEqual([now.unknown,now.textures,now.renderbuffers],[6,4096,100*50*2])
  assert.equal(now.total,now.buffers+now.textures+now.renderbuffers)
  for(const name of ['texStorage2D','texImage2D','texImage3D','compressedTexImage2D','compressedTexImage3D','copyTexImage2D'])
    assert(gl.reached[name].length>0,name+' still reached the context')
  // Every format of the table, a texel each.
  const sizes=[[R8,1],[RG8,2],[RGBA8,4],[SRGBA8,4],[RGBA16F,8],[RGBA32F,16],[RGBA32UI,16],[DEPTH16,2],[DEPTH24,4],[DEPTH32F,4]]
  for(const [format,size] of sizes){
    const one={},before=read().textures
    gl.bindTexture(FLAT,one)
    gl.texStorage2D(FLAT,1,format,1,1)
    assert.equal(read().textures-before,size,format.toString(16))
  }
  assert.equal(read().unknown,6)
})

test('only the calls that make and delete are wrapped, once a context, and a lost one holds nothing',()=>{
  const gl=context(),{drawElements,bufferSubData,texSubImage2D,bindBuffer,bindTexture,getParameter}=gl
  const read=held(gl),wrapped=gl.bufferData
  assert.equal(held(gl),read)
  assert.equal(gl.bufferData,wrapped,'Not wrapped twice')
  assert.deepEqual([gl.drawElements,gl.bufferSubData,gl.texSubImage2D,gl.bindBuffer,gl.bindTexture,gl.getParameter],
    [drawElements,bufferSubData,texSubImage2D,bindBuffer,bindTexture,getParameter])
  const a={},t={},r={}
  gl.bindBuffer(ARRAY,a)
  gl.bufferData(ARRAY,200*MB,0x88E4)
  gl.bindTexture(FLAT,t)
  gl.texStorage2D(FLAT,1,RGBA8,4096,4096)
  gl.bindRenderbuffer(RENDERBUFFER,r)
  gl.renderbufferStorage(RENDERBUFFER,DEPTH24,1024,1024)
  for(let k=0;k<100;k++){
    gl.drawElements(4,3,0x1403,0)
    gl.bufferSubData(ARRAY,0,new Float32Array(4))
    gl.texSubImage2D(FLAT,0,0,0,1,1,RGBA,BYTE,null)
  }
  assert.deepEqual(read(),{buffers:200*MB,textures:64*MB,renderbuffers:4*MB,unknown:0,total:268*MB,calls:3})
  gl.lose()
  assert.deepEqual(read(),{buffers:0,textures:0,renderbuffers:0,unknown:0,total:0,calls:3})
  // What is deleted after the loss takes nothing off, and a lost context
  // counts nothing new.
  gl.deleteBuffer(a)
  gl.deleteTexture(t)
  gl.bufferData(ARRAY,1000,0x88E4)
  gl.texStorage2D(FLAT,1,RGBA8,4,4)
  assert.deepEqual(bytes(read),[0,0,0])
  // A context that says it is lost, where no event told of it.
  const quiet=context()
  delete quiet.canvas
  const other=held(quiet)
  assert.notEqual(other,read)
  quiet.bindBuffer(ARRAY,{})
  quiet.bufferData(ARRAY,64,0x88E4)
  assert.equal(other().total,64)
  quiet.lost=true
  assert.equal(other().total,0)
  // A context without one of the calls is left without it.
  const bare=context()
  delete bare.texStorage3D
  held(bare)
  assert.equal(bare.texStorage3D,undefined)
})

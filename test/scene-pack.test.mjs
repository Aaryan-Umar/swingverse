import test from 'node:test'
import assert from 'node:assert/strict'
import {optionalPaintings,splitPack,STEP} from '../scripts/scene-parts.mjs'
import {loadPack,wantedParts} from '../src/delivery.js'

// A scene pack in miniature: header, index, paintings, model tail,
// as scripts/pack.mjs writes it and src/load.js reads it.
function pack(paintings,tail=100){
  const index=Buffer.from(JSON.stringify({
    paintings:paintings.map(([name,length])=>[name,length,'ktx2']),descriptor:{}}))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(index.length)
  return Buffer.concat([header,index,
    ...paintings.map(([,length],i)=>Buffer.alloc(length,i+1)),
    Buffer.alloc(tail,9)])
}
const scene=()=>pack([['sundown',1000],['east',2000],['flight',3000]])

test('the flight mural is cut out as its own tagged part',()=>{
  const bytes=scene()
  const optional=optionalPaintings(bytes)
  assert.equal(optional.length,1)
  assert.equal(optional[0].name,'flight')
  assert.equal(optional[0].length,3000)
  const parts=splitPack(bytes,optional)
  // The parts partition the pack exactly, in order, no gaps or overlaps.
  let at=0
  for(const part of parts){
    assert.equal(part.offset,at)
    assert.ok(part.length>0&&part.length<=STEP)
    at+=part.length
  }
  assert.equal(at,bytes.length)
  const tagged=parts.filter(p=>p.when)
  assert.equal(tagged.length,1)
  assert.equal(tagged[0].when,'flight')
  assert.equal(tagged[0].offset,optional[0].offset)
  assert.equal(tagged[0].length,3000)
  // Names keep the served shape worker/files.js allows.
  for(const part of parts)assert.match(part.url,/^\.\/scene\/[0-9a-f]{16}-\d+$/)
})

test('a pack that is not a scene pack is cut plain',()=>{
  // The CI stub and a person's pack (no paintings) have no optional
  // ranges; garbage must not fail the build either.
  for(const bytes of [Buffer.from('swingverse-ci-stub-pack\n'.repeat(64)),
    pack([]),Buffer.alloc(0),Buffer.from([255,255,255,255,1,2,3])]){
    assert.deepEqual(optionalPaintings(bytes),[])
    const parts=splitPack(bytes,optionalPaintings(bytes))
    assert.equal(parts.reduce((n,p)=>n+p.length,0),bytes.length)
    assert.ok(parts.every(p=>!p.when))
  }
  // An index whose paintings run past the pack is not trusted.
  const lying=pack([['flight',10]])
  const index=JSON.parse(lying.subarray(4,4+lying.readUInt32LE(0)))
  index.paintings[0][1]=lying.length*2
  const size=Buffer.byteLength(JSON.stringify(index))
  const rebuilt=Buffer.alloc(4+size+10)
  rebuilt.writeUInt32LE(size)
  rebuilt.write(JSON.stringify(index),4)
  assert.deepEqual(optionalPaintings(rebuilt),[])
})

test('wantedParts drops only a null-target painting',()=>{
  const parts=splitPack(scene(),optionalPaintings(scene()))
  const manhattan=wantedParts(parts,{sundown:{},east:{},flight:null})
  assert.ok(manhattan.every(p=>!p.when))
  assert.equal(manhattan.reduce((n,p)=>n+p.length,0),
    scene().length-3000)
  // Sunset (a target for flight) and no targets at all fetch it all.
  assert.equal(wantedParts(parts,{flight:{}}).length,parts.length)
  assert.equal(wantedParts(parts).length,parts.length)
})

test('loadPack reassembles around a skipped part',async()=>{
  const bytes=scene()
  const parts=wantedParts(splitPack(bytes,optionalPaintings(bytes)),
    {flight:null})
  const fetched=[]
  const saved={fetch:globalThis.fetch,location:globalThis.location,
    edge:globalThis.__EDGE__}
  globalThis.__EDGE__=false
  globalThis.location={href:'http://localhost/'}
  globalThis.fetch=async url=>{
    fetched.push(String(url))
    const part=parts.find(p=>String(url).endsWith(p.url.slice(1)))
    assert.ok(part,'only wanted parts are fetched: '+url)
    return new Response(bytes.subarray(part.offset,part.offset+part.length))
  }
  try{
    const shares=[]
    const file=await loadPack(parts,n=>shares.push(n))
    const out=Buffer.from(file)
    assert.equal(out.length,bytes.length)
    const [flight]=optionalPaintings(bytes)
    // Everything fetched lands at its pack offset; the mural's place
    // is empty, and the model tail after it is intact.
    assert.ok(out.subarray(0,flight.offset)
      .equals(bytes.subarray(0,flight.offset)))
    assert.ok(out.subarray(flight.offset,flight.offset+flight.length)
      .every(b=>b===0))
    assert.ok(out.subarray(flight.offset+flight.length)
      .equals(bytes.subarray(flight.offset+flight.length)))
    assert.equal(fetched.length,parts.length)
    assert.ok(Math.abs(shares.at(-1)-.71)<1e-9)
  }finally{
    globalThis.fetch=saved.fetch
    globalThis.location=saved.location
    globalThis.__EDGE__=saved.edge
  }
})

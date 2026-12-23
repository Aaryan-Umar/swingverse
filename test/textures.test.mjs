// The CC0 texture puller (scripts/textures.mjs): map/download picking,
// the zip reader, and the licence record. No network in here.
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import test from 'node:test'
import {ambientMapName,licenceMarkdown,pickAmbientDownload,pickPolyHavenMaps,polyHavenSlugs,slugify,unzipEntries}
  from '../scripts/textures.mjs'

test('poly haven maps are picked by alias, resolution and format',()=>{
  const files={
    Diffuse:{'1k':{jpg:{url:'d1.jpg',size:10,md5:'a'},png:{url:'d1.png'}},
      '2k':{jpg:{url:'d2.jpg'}}},
    nor_gl:{'2k':{jpg:{url:'n2.jpg'}}},
    Rough:{'1k':{png:{url:'r1.png'}}},
    blend:{'1k':{blend:{url:'x.blend'}}}
  }
  const picked=pickPolyHavenMaps(files,'1k')
  assert.equal(picked.color.url,'d1.jpg')
  assert.equal(picked.normal.url,'n2.jpg') // nearest offered resolution
  assert.equal(picked.roughness.url,'r1.png')
  assert.deepEqual(pickPolyHavenMaps(null),{})
  assert.deepEqual(polyHavenSlugs({results:[{slug:'asphalt_03',score:.7},{slug:'asphalt_02'}]}),
    ['asphalt_03','asphalt_02'])
})

test('ambientcg download is the asked jpg zip, else the smallest',()=>{
  const asset={downloadFolders:{default:{downloadFiletypeCategories:{zip:{downloads:[
    {attribute:'2K-JPG',size:200,downloadLink:'big'},
    {attribute:'1K-JPG',size:100,downloadLink:'small'},
    {attribute:'1K-PNG',size:300,downloadLink:'png'}
  ]}}}}}
  assert.equal(pickAmbientDownload(asset,'1k').downloadLink,'small')
  assert.equal(pickAmbientDownload(asset,'4k').downloadLink,'small')
  assert.equal(pickAmbientDownload({},'1k'),null)
  assert.equal(ambientMapName('Bricks097_1K-JPG_Color.jpg'),'color')
  assert.equal(ambientMapName('Bricks097_NormalGL.jpg'),'normal')
  assert.equal(ambientMapName('Bricks097_NormalDX.jpg'),null) // OpenGL only
  assert.equal(ambientMapName('preview.png'),null)
})

// A one-entry zip, built the way ambientCG's are (deflate).
function zipOf(name,data){
  const packed=deflateRawSync(data)
  const nameBytes=Buffer.from(name)
  const local=Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(8,8)
  local.writeUInt32LE(packed.length,18);local.writeUInt32LE(data.length,22)
  local.writeUInt16LE(nameBytes.length,26)
  const central=Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(8,10)
  central.writeUInt32LE(packed.length,20);central.writeUInt32LE(data.length,24)
  central.writeUInt16LE(nameBytes.length,28)
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10)
  end.writeUInt32LE(central.length+nameBytes.length,12)
  end.writeUInt32LE(local.length+nameBytes.length+packed.length,16)
  return Buffer.concat([local,nameBytes,packed,central,nameBytes,end])
}

test('zip reader reads deflated entries and refuses escaping names',()=>{
  const [entry]=unzipEntries(zipOf('a/Bricks_Color.jpg',Buffer.from('pixels')))
  assert.equal(entry.name,'a/Bricks_Color.jpg')
  assert.equal(entry.data.toString(),'pixels')
  assert.throws(()=>unzipEntries(zipOf('../evil.jpg',Buffer.from('x'))),/unsafe/)
  assert.throws(()=>unzipEntries(Buffer.from('nope')),/not a zip/)
})

test('licence record names the source, page and CC0 terms',()=>{
  const markdown=licenceMarkdown({textures:[{key:'polyhaven-asphalt',source:'polyhaven',
    id:'asphalt',name:'Asphalt',authors:['A Person'],page:'https://polyhaven.com/a/asphalt',
    resolution:'1k',keptSize:512,retrieved:'2026-12-22',
    files:{color:{path:'polyhaven-asphalt/color.webp',sha256:'a'.repeat(64),from:'asphalt_diff_1k.jpg'}}}]})
  assert.match(markdown,/CC0 1\.0/)
  assert.match(markdown,/Poly Haven/)
  assert.match(markdown,/A Person/)
  assert.equal(slugify('PavingStones036'),'pavingstones036')
})

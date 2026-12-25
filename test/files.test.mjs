// Deployed, the asset host sends the game's files by itself, with the
// headers the build writes into `_headers`, and runs the Worker only for
// the paths in `run_worker_first`. Both must answer a file as the Worker
// would.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import worker from '../worker/index.js'
import {direct,headersFile,uploadable,workerFirst} from '../worker/files.js'

// A rule's path as the asset host reads it: one `*` for any characters.
const glob=rule=>new RegExp('^'+rule.split('*').map(part=>part.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*')+'$')

// `_headers` read back into [path, {name: value}] rules.
function rules(text){
  const out=[]
  for(const line of text.split('\n')){
    if(!line.trim()||line.startsWith('#'))continue
    if(line.startsWith('/'))out.push([line.trim(),{}])
    else{
      const at=line.indexOf(':')
      out.at(-1)[1][line.slice(0,at).trim().toLowerCase()]=line.slice(at+1).trim()
    }
  }
  return out
}

const samples=['/assets/index-Bx4rztk1.js','/assets/courses-8bIKU5yT.css','/assets/barlow-latin-800-BaEn-VSx.woff2',
  '/assets/barlow-latin-800-CIcWFzQg.woff','/assets/crossings-D0Ya__3e.mp3','/assets/kai-Cp9SFhKV.webp','/assets/color-Ab12Cd34.ktx2',
  '/suit/ffh-classicv2-albedo2048.ktx2','/ktx2/basis_transcoder.js','/ktx2/basis_transcoder.wasm',
  '/island/base-8cdfb690df.bin','/island/index.json','/island/plan.json','/favicon.ico','/apple-touch-icon.png',
  '/icon-192.png','/icon-512.png','/manifest.webmanifest','/share.jpg']

test('the Worker config runs the Worker first for exactly the paths files.js names',()=>{
  const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8').replace(/^\s*\/\/.*$/gm,''))
  assert.deepEqual(config.assets.run_worker_first,workerFirst)
})

test('a file the asset host sends by itself gets the headers the Worker gives it',async()=>{
  const all=rules(headersFile())
  const ASSETS={async fetch(){return new Response('x',{headers:{'Content-Type':'text/plain'}})}}
  for(const path of samples){
    assert.ok(!workerFirst.some(rule=>glob(rule).test(path)),path+' must not need the Worker')
    // One rule per path: a second would have its values joined to the first's.
    const matched=all.filter(([rule])=>glob(rule).test(path))
    assert.equal(matched.length,1,path)
    const byWorker=await worker.fetch(new Request('https://example.com'+path),{ASSETS})
    assert.equal(byWorker.status,200,path)
    const wanted=Object.fromEntries([...byWorker.headers].filter(([name])=>name!=='content-length'))
    assert.deepEqual(matched[0][1],wanted,path)
  }
})

test('the page, the scene and the Worker\'s routes still reach the Worker',()=>{
  for(const path of ['/','/index.html','/scene/36a0d105594b6746-0','/play','/play/live','/play/attempt',
    '/vitals','/race/board','/courses/list','/crowd','/crowd/rooms']){
    assert.ok(workerFirst.some(rule=>glob(rule).test(path)),path)
    assert.ok(!direct().some(([rule])=>glob(rule).test(path)),path)
  }
})

test('only files served as the Worker serves them may be uploaded',()=>{
  for(const path of [...samples,'/index.html','/scene/36a0d105594b6746-0','/_headers'])assert.ok(uploadable(path),path)
  for(const path of ['/island/zones.json','/assets/x.png','/assets/a.b.js','/notes.txt','/apple-touch-icon-precomposed.png',
    '/scene/plain.bin'])assert.ok(!uploadable(path),path)
})

test('a missing file is a plain 404, whatever headers the asset host adds',async()=>{
  const ASSETS={async fetch(){return new Response(null,{status:404,headers:{'Cache-Control':'public,max-age=31536000,immutable',
    'Content-Type':'text/javascript'}})}}
  const response=await worker.fetch(new Request('https://example.com/assets/gone-abc123.js'),{ASSETS})
  assert.equal(response.status,404)
  assert.equal(response.headers.get('cache-control'),null)
  assert.equal(response.headers.get('content-type'),null)
  assert.equal(response.headers.get('x-frame-options'),'DENY')
})

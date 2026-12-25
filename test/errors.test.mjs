// In-game error reporting: the page hook sanitises and caps what it
// sends, the Worker re-sanitises, rate-limits, logs, and forwards to
// Sentry only when a DSN secret is configured. No visitor detail in any
// of it.
import assert from 'node:assert/strict'
import test from 'node:test'
import {errorPayload,installErrorReporting,payloadOf,sanitiseText,sourceName}
  from '../src/error-report.js'
import {errors,resetErrorRate,sentryEvent,sentryTarget} from '../worker/errors.js'
import worker from '../worker/index.js'

const request=(body,headers={})=>{
  const text=typeof body==='string'?body:JSON.stringify(body)
  return new Request('https://example.com/errors',{method:'POST',
    headers:{'Content-Type':'application/json','Origin':'https://example.com',
      'Content-Length':String(text.length),...headers},body:text})
}
const good={version:1,kind:'error',message:'boom',stack:'at f (index-abc.js:1:2)',
  source:'index-abc.js',line:1,col:2,city:'sunset',release:null}

test('sanitising strips urls, emails and tokens, and caps length',()=>{
  const clean=sanitiseText('failed https://x.test/?room=secret for a@b.co token abcdefghijklmnopqrstuvwxyz012345',300)
  assert.ok(!clean.includes('secret')&&!clean.includes('a@b.co')&&!clean.includes('abcdefghijklmnopqrstuvwxyz'))
  assert.equal(sanitiseText('word '.repeat(200),300).length,300)
  assert.equal(sourceName('https://example.com/assets/index-abc.js?v=1'),'index-abc.js')
  assert.equal(sourceName('../../etc/passwd'),'passwd')
})

test('payload keeps only the known, bounded fields',()=>{
  const body=errorPayload({...good,name:'Nathan',position:[1,2],message:'word '.repeat(100)})
  assert.deepEqual(Object.keys(body).sort(),
    ['city','col','kind','line','message','release','source','stack','version'])
  assert.equal(body.message.length,300)
  assert.equal(errorPayload({kind:'nope',message:'x'}),null)
  assert.equal(errorPayload({kind:'error',message:'  '}),null)
  assert.equal(payloadOf(new Error('bad'),'rejection').kind,'rejection')
})

test('page hook dedupes, caps, and never throws',()=>{
  const listeners={}
  const sent=[]
  const host={location:{search:''},addEventListener:(t,f)=>listeners[t]=f,removeEventListener:()=>{}}
  const hook=installErrorReporting({target:host,city:'manhattan',maxPerPage:2,
    send:body=>{sent.push(body);return true}})
  listeners.error({error:new Error('one'),filename:'https://x/a.js',lineno:3,colno:4})
  listeners.error({error:new Error('one'),filename:'https://x/a.js',lineno:3,colno:4})
  listeners.unhandledrejection({reason:new Error('two')})
  listeners.unhandledrejection({reason:new Error('three')})
  assert.equal(sent.length,2)
  assert.equal(sent[0].source,'a.js')
  assert.equal(sent[0].city,'manhattan')
  hook.stop()
  const off=installErrorReporting({target:{...host,location:{search:'?errors=off'}},
    send:()=>{throw Error('must not send')}})
  assert.equal(off.report(new Error('x')),false)
})

test('worker accepts, re-sanitises and logs one report',async()=>{
  resetErrorRate()
  const logged=[]
  const response=await errors(request({...good,message:'boom https://x.test/?k=secret',name:'Nathan'}),
    {},null,Date.now(),{log:(...args)=>logged.push(args)})
  assert.equal(response.status,204)
  assert.equal(logged.length,1)
  assert.equal(logged[0][0],'client-error')
  assert.ok(!logged[0][1].includes('secret')&&!logged[0][1].includes('Nathan'))
})

test('worker refuses other origins, methods, shapes and floods',async()=>{
  resetErrorRate()
  const quiet={log:()=>{}}
  assert.equal((await errors(request(good,{'Origin':'https://evil.test'}),{},null,Date.now(),quiet)).status,404)
  assert.equal((await errors(new Request('https://example.com/errors'),{},null,Date.now(),quiet)).status,404)
  assert.equal((await errors(request({version:2}),{},null,Date.now(),quiet)).status,400)
  assert.equal((await errors(request('not json'),{},null,Date.now(),quiet)).status,400)
  let last
  for(let i=0;i<12;i++)last=await errors(request(good),{},null,Date.now(),quiet)
  assert.equal(last.status,429)
})

test('sentry forwarding only with a valid DSN, and carries no visitor detail',async()=>{
  resetErrorRate()
  assert.equal(sentryTarget('not a dsn'),null)
  assert.equal(sentryTarget('https://key@o1.ingest.sentry.io/123').url,
    'https://o1.ingest.sentry.io/api/123/store/')
  const calls=[]
  const response=await errors(request(good),{SENTRY_DSN:'https://key@o1.ingest.sentry.io/123'},
    null,Date.now(),{log:()=>{},fetchImpl:async(url,init)=>{
      calls.push([url,init]);return new Response(null,{status:200})}})
  assert.equal(response.status,204)
  assert.equal(calls.length,1)
  const event=JSON.parse(calls[0][1].body)
  assert.equal(event.message.formatted,'boom')
  assert.equal(event.tags.city,'sunset')
  assert.ok(!('user' in event)&&!('request' in event))
  assert.ok(!JSON.stringify(event).includes('example.com'))
  assert.equal(sentryEvent({...good,stack:''}).exception.values[0].stacktrace,undefined)
})

test('the worker routes /errors to the endpoint',async()=>{
  resetErrorRate()
  const response=await worker.fetch(request(good),{ASSETS:{fetch:async()=>new Response(null,{status:404})}})
  assert.equal(response.status,204)
})

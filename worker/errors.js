// In-game error reports (src/error-report.js): POST /errors, same origin
// only, one small JSON report per request. Every report is re-sanitised
// here — the page's word is never trusted — then written to the Worker's
// log (Cloudflare dashboard > Workers > swing > Logs), where it can be
// read with no extra service and no database. If the SENTRY_DSN secret is
// set on the Worker (`npx wrangler secret put SENTRY_DSN`), the same
// sanitised report is also forwarded to Sentry from here, so no Sentry
// script or DSN ever reaches the page. See docs/integrations.md.
//
// Privacy: nothing about the visitor is kept or forwarded — no address,
// user agent, name or position. The connecting address is hashed with the
// day, held in memory only, and used solely to rate-limit; it is never
// logged or sent on. Rate limits: a few reports a minute per visitor and
// a global ceiling per isolate, plus the optional ERROR_LIMIT rate-limit
// binding (wrangler.jsonc) when it is configured.
import {errorPayload} from '../src/error-report.js'
import {trouble} from './trouble.js'

export const ERROR_RATE={perVisitor:10,global:300,windowMs:60000,maxVisitors:5000}
const MAX_BODY=4096

// Fixed-window counters in isolate memory. A new isolate starts empty,
// which is fine: this blunts floods, it is not accounting.
let windowStart=0,globalCount=0
const visitors=new Map()
export function resetErrorRate(){windowStart=0;globalCount=0;visitors.clear()}

async function visitorKey(request,now){
  const address=request.headers.get('CF-Connecting-IP')??'local'
  const day=new Date(now).toISOString().slice(0,10)
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(day+' '+address))
  return [...new Uint8Array(digest).slice(0,8)].map(b=>b.toString(16).padStart(2,'0')).join('')
}

async function limited(request,env,now){
  if(now-windowStart>=ERROR_RATE.windowMs){
    windowStart=now;globalCount=0;visitors.clear()
  }
  if(globalCount>=ERROR_RATE.global)return true
  const key=await visitorKey(request,now)
  const count=visitors.get(key)??0
  if(count>=ERROR_RATE.perVisitor)return true
  if(visitors.size>=ERROR_RATE.maxVisitors&&!visitors.has(key))return true
  visitors.set(key,count+1)
  globalCount++
  // The platform limiter, when bound, is the one that holds across
  // isolates; the counters above still apply without it.
  if(env?.ERROR_LIMIT){
    try{
      const {success}=await env.ERROR_LIMIT.limit({key})
      if(!success)return true
    }catch(error){trouble('errors-limit',error)}
  }
  return false
}

const reply=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}})

// Sentry's store endpoint, from a DSN of the form
// https://<public-key>@<host>/<project-id>. Returns null for anything
// else, so a mistyped secret disables forwarding instead of erroring.
export function sentryTarget(dsn){
  try{
    const url=new URL(dsn)
    const project=url.pathname.split('/').filter(Boolean).at(-1)
    if(url.protocol!=='https:'||!url.username||!/^\d+$/.test(project??''))return null
    return {url:`https://${url.host}/api/${project}/store/`,key:url.username}
  }catch{return null}
}

// The Sentry event for one sanitised report. Deliberately no `user`,
// `request` headers or address: Sentry sees the Worker's egress, never
// the player. Stack lines become plain frames by file name only.
export function sentryEvent(report,now=Date.now()){
  const frames=report.stack.split('\n').filter(Boolean).slice(0,12).reverse().map(line=>{
    const at=/([\w.-]+\.js):(\d+)(?::(\d+))?/.exec(line)
    return at?{filename:at[1],lineno:Number(at[2]),colno:at[3]?Number(at[3]):null,
      function:line.replace(/^at\s+/,'').slice(0,120)}:{function:line.slice(0,120)}
  })
  return {
    event_id:[...crypto.getRandomValues(new Uint8Array(16))]
      .map(b=>b.toString(16).padStart(2,'0')).join(''),
    timestamp:new Date(now).toISOString(),
    platform:'javascript',
    level:'error',
    logger:'swingverse-worker',
    message:{formatted:report.message},
    exception:{values:[{type:report.kind==='rejection'?'UnhandledRejection':'Error',
      value:report.message,...(frames.length?{stacktrace:{frames}}:{})}]},
    tags:{city:report.city,kind:report.kind,...(report.release?{release:report.release}:{})},
    ...(report.release?{release:report.release}:{})
  }
}

async function forward(report,env,now,fetchImpl){
  const target=sentryTarget(env?.SENTRY_DSN)
  if(!target)return
  try{
    const response=await fetchImpl(target.url,{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'X-Sentry-Auth':`Sentry sentry_version=7, sentry_client=swingverse-worker/1.0, sentry_key=${target.key}`
      },
      body:JSON.stringify(sentryEvent(report,now))
    })
    if(!response.ok)trouble('errors-sentry','status '+response.status)
  }catch(error){trouble('errors-sentry',error)}
}

// `log` and `fetchImpl` are injectable for tests.
export async function errors(request,env,ctx,now=Date.now(),
  {log=(...args)=>console.error(...args),fetchImpl=(...args)=>fetch(...args)}={}){
  const size=Number(request.headers.get('Content-Length'))
  if(request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||
    request.headers.get('Content-Type')?.split(';')[0]!=='application/json'||
    !(size>0&&size<=MAX_BODY))return reply(404)
  const body=await request.json().catch(()=>null)
  // Only the known fields, re-sanitised: extra fields a page invents
  // (a name, a position) are dropped here, never logged or forwarded.
  const report=body&&typeof body==='object'&&body.version===1?errorPayload(body):null
  if(!report)return reply(400)
  if(await limited(request,env,now))return reply(429)
  log('client-error',JSON.stringify(report))
  const sending=forward(report,env,now,fetchImpl)
  if(ctx?.waitUntil)ctx.waitUntil(sending)
  else await sending
  return reply(204)
}

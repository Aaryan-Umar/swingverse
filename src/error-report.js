// Lightweight in-game error reporting: uncaught errors and unhandled
// rejections are sent to the Worker's own /errors endpoint (worker/errors.js),
// which logs them and, only if a Sentry DSN secret is configured there,
// forwards them to Sentry. No third-party script runs in the page.
//
// Privacy: a report holds the error kind, a sanitised message and stack
// (URLs, email addresses and long tokens stripped, lengths capped), the
// script's file name and line, and the city. No user agent, player name,
// position, storage, cookies or network address are read or sent. At most
// a few distinct errors per page load are sent, so a repeating failure
// cannot flood the endpoint. ?errors=off turns it off for that page.
// This module is imported by the Worker too, for the shared sanitising:
// nothing here may touch the DOM at import time.

export const ERROR_LIMITS={message:300,stack:1500,stackLines:12,source:120,release:64}
export const ERROR_KINDS=['error','rejection']
export const ERROR_CITIES=['manhattan','sunset','unknown']

// Strip anything that could identify a person or a session out of free
// text: whole URLs (query strings and invite/room links live there),
// email addresses, and long opaque tokens. Control characters go too.
export function sanitiseText(value,max){
  const text=String(value??'')
    .replace(/https?:\/\/[^\s)'"<>]+/gi,'[url]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g,'[email]')
    .replace(/\b[A-Za-z0-9+/=_-]{24,}\b/g,'[token]')
    .replace(/[\x00-\x1f\x7f]+/g,' ')
    .replace(/\s+/g,' ')
    .trim()
  return text.slice(0,max)
}

// A stack, kept to its first lines with the same stripping. Frame file
// names survive (they name our own hashed bundles); URLs do not.
export function sanitiseStack(value){
  if(typeof value!=='string')return ''
  // Keep each frame's file name and line, drop the address it came from.
  const framed=value.replace(/https?:\/\/[^\s)'"<>]*\/([\w.-]+\.(?:js|mjs))(?=[:\s)]|$)/gi,'$1')
  return framed.split('\n').slice(0,ERROR_LIMITS.stackLines)
    .map(line=>sanitiseText(line,200)).filter(Boolean).join('\n')
    .slice(0,ERROR_LIMITS.stack)
}

// Just a file name, never a path or URL: "index-AbC123.js", not where it
// was fetched from.
export function sourceName(value){
  const base=String(value??'').split(/[?#]/)[0].split('/').filter(Boolean).at(-1)??''
  return /^[\w.-]+$/.test(base)?base.slice(0,ERROR_LIMITS.source):''
}

const boundedInt=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max?value:null

// The one report shape, built the same way on the page and re-checked in
// the Worker. Returns null for anything that is not a report.
export function errorPayload(input){
  if(!input||typeof input!=='object')return null
  const kind=ERROR_KINDS.includes(input.kind)?input.kind:null
  const message=sanitiseText(input.message,ERROR_LIMITS.message)
  if(!kind||!message)return null
  const release=typeof input.release==='string'&&/^[\w.-]+$/.test(input.release)
    ?input.release.slice(0,ERROR_LIMITS.release):null
  return {
    version:1,
    kind,
    message,
    stack:sanitiseStack(input.stack),
    source:sourceName(input.source),
    line:boundedInt(input.line,1000000),
    col:boundedInt(input.col,1000000),
    city:ERROR_CITIES.includes(input.city)?input.city:'unknown',
    release
  }
}

export function payloadOf(error,kind='error',extra={}){
  const err=error instanceof Error?error:null
  return errorPayload({
    kind,
    message:err?err.message:String(error??''),
    stack:err?.stack??'',
    ...extra
  })
}

// Install the page hooks. `send` is injectable for tests; by default a
// beacon (survives the page closing), falling back to a keepalive fetch.
// Reporting must never throw into the game, whatever fails.
export function installErrorReporting({enabled=true,endpoint='/errors',city='unknown',
  release=null,maxPerPage=5,send=null,target=null}={}){
  const off={report:()=>false,stop:()=>{}}
  if(!enabled)return off
  const host=target??(typeof window!=='undefined'?window:null)
  if(!host?.addEventListener)return off
  try{
    if(new URLSearchParams(host.location?.search??'').get('errors')==='off')return off
  }catch{/* No readable address: report as usual. */}
  const seen=new Set()
  let sent=0
  const deliver=body=>{
    if(send)return send(body)
    const text=JSON.stringify(body)
    try{
      if(host.navigator?.sendBeacon?.(endpoint,new Blob([text],{type:'application/json'})))return true
    }catch{/* Fall through to fetch. */}
    try{
      host.fetch?.(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:text,keepalive:true})?.catch?.(()=>{})
      return true
    }catch{return false}
  }
  function report(error,kind='error',extra={}){
    try{
      if(sent>=maxPerPage)return false
      const body=payloadOf(error,kind,{city,release,...extra})
      if(!body)return false
      const signature=[body.kind,body.message,body.source,body.line].join('|')
      if(seen.has(signature))return false
      seen.add(signature)
      sent++
      return deliver(body)
    }catch{return false}
  }
  const onError=event=>report(event?.error??event?.message,'error',
    {source:event?.filename,line:event?.lineno,col:event?.colno})
  const onRejection=event=>report(event?.reason,'rejection')
  host.addEventListener('error',onError)
  host.addEventListener('unhandledrejection',onRejection)
  return {
    report,
    stop(){
      host.removeEventListener?.('error',onError)
      host.removeEventListener?.('unhandledrejection',onRejection)
    }
  }
}

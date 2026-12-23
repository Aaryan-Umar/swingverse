import {identity,agree,context} from '../src/delivery.js'
import {activity} from './activity.js'
import {live} from './live.js'
import {attempts} from './attempts.js'
import {vitals,sweep} from './vitals.js'
import {race,recount} from './race.js'
import {archive} from './history.js'
import {community} from './community.js'
import {sender,Tally} from './tally.js'
import {trouble} from './trouble.js'
import {errors} from './errors.js'
import {crowd,rooms} from './crowd.js'
import {assetTypes,fileOf,guarded} from './files.js'
export {CrowdRoom} from './crowd.js'

// The Durable Object the play records wait in (tally.js): Cloudflare finds
// its class here.
export {Tally}

// Scene blocks are only served to same-origin POSTs carrying an ephemeral
// public key, encrypted per request. Each response is one bounded block.
// The browser still decodes the data in memory to render it.
async function scene(request,env,url){
  if(request.method!=='POST'||request.headers.get('origin')!==url.origin||
    Number(request.headers.get('content-length'))!==65)return new Response(null,{status:404})
  const peer=await request.arrayBuffer()
  const server=await identity()
  let key
  try{key=await agree(server.privateKey,peer,'encrypt')}
  catch{return new Response(null,{status:400})}
  const block=await env.ASSETS.fetch(new URL(url.pathname,url.origin))
  if(!block.ok)return new Response(null,{status:404})
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const body=await crypto.subtle.encrypt(context(url.pathname,iv),key,await block.arrayBuffer())
  const response=new Uint8Array(77+body.byteLength)
  response.set(new Uint8Array(server.bytes))
  response.set(iv,65)
  response.set(new Uint8Array(body),77)
  return new Response(response,{headers:{
    'Content-Type':'application/octet-stream',
    'Cache-Control':'private, no-store',
    'Cross-Origin-Resource-Policy':'same-origin'
  }})
}

// The main page may be framed by itself and by X, which plays the game
// inside a post. Posts keep framing the link they were made with, so the
// main page must never refuse it. Nothing else may be framed.
export const embedders="'self' https://x.com https://twitter.com https://*.x.com https://*.twitter.com"
export {assetTypes}

// The page, and the files of files.js. The page is revalidated on every
// visit so a release is picked up at once. Deployed, the asset host sends
// most files itself with the same headers (files.js, `_headers`), so this
// answers only for what it does not hold, the page and the files asked for
// under another name.
async function serve(request,env,url,path){
  const entry=path==='/'||path==='/index.html'
  if(/^\/scene\/[0-9a-f]{16}-\d+$/.test(path))return scene(request,env,url)
  const file=fileOf(path)
  if(!(entry||file)||!['GET','HEAD'].includes(request.method))return new Response(null,{status:404})
  const source=await env.ASSETS.fetch(file&&file.source!==path?new Request(new URL(file.source,url),request):request)
  // A file not there is a plain 404, whatever the asset host's rules for
  // the name: never one a browser would keep.
  if(source.status===404)return new Response(null,{status:404})
  const response=new Response(source.body,source)
  if(source.ok){
    response.headers.set('Cache-Control',file?file.cache:'no-cache')
    if(file)response.headers.set('Content-Type',file.type)
  }
  return response
}

// A site served at more than one address can name one of them its home
// (HOME, e.g. https://example.com). The page, and what else the Worker
// serves, asked for anywhere else move there for good, keeping the path and
// query; the files the asset host sends by itself are sent where asked. What the game posts is
// still answered where it arrives, so a page opened before a move can finish
// its session: a browser turns a redirected POST into a GET, and the reply
// would come from another origin.
export function moved(request,home){
  if(!home||!['GET','HEAD'].includes(request.method))return null
  const url=new URL(request.url),target=new URL(home)
  if(url.host===target.host)return null
  return new Response(null,{status:301,headers:{
    'Location':target.origin+url.pathname+url.search,
    // Browsers keep a permanent redirect without one; a day leaves room to undo it.
    'Cache-Control':'public,max-age=86400'
  }})
}

// The databases. PLAY holds the race: boards, names, tickets, published
// courses. The play records (sessions, attempts, load tallies) and their
// totals go to STATS when it is bound, else to PLAY as well, so a burst of
// them never holds up a race time. With the TALLY Durable Object bound they
// wait there a few seconds and go in batches (tally.js); BUFFER=off writes
// them one request at a time, as before.
export const statsOf=env=>env.STATS??env.PLAY
async function telemetry(request,env,ctx,path){
  const stats=statsOf(env),send=sender(env,ctx)
  if(path==='/play')return activity(request,stats,Date.now(),{send})
  if(path==='/play/attempt')return attempts(request,stats,Date.now(),{send,play:env.PLAY,remember:true})
  if(path==='/vitals')return vitals(request,stats,Date.now(),{send})
  return everyone(await live(request,stats,undefined,undefined,{store:env.STATS?'live_stats':'race_stats'}),request,env)
}
// Those playing now: the browsers in play in a tab on show, or, where there
// are more, everyone in the multiplayer rooms, a paused or hidden page in a
// room counted as playing. The rooms list is the one the Multiplayer panel
// reads (crowd.js), kept for ten seconds as the count is.
export async function everyone(response,request,env,list=rooms){
  if(response.status!==200)return response
  const body=await response.json()
  const answer=extra=>new Response(JSON.stringify({...body,...extra}),{status:200,headers:response.headers})
  try{
    const url=new URL('/crowd/rooms',request.url)
    const listed=await list(new Request(url),env,url)
    if(listed.status!==200||!listed.headers.get('Content-Type')?.includes('json'))return answer()
    const {cities}=await listed.json()
    const inRooms=Object.values(cities??{}).flat().reduce((n,k)=>n+(Number.isSafeInteger(k)&&k>0?k:0),0)
    return answer(inRooms>body.live?{live:inRooms}:{})
  }catch{
    return answer()
  }
}
const telemetryPaths=new Set(['/play','/play/live','/play/attempt','/vitals'])

// The schedule's pass: the totals kept up from the play records changed
// since the last one, the two counts the leaderboard shows copied to the
// race's database, then, with an archive bound, the oldest day of raw
// records moved into it (history.js), and load tallies past 90 days swept.
export async function tend(env,now=Date.now()){
  const stats=statsOf(env)
  const counts=await recount(env.PLAY,now,stats)
  if(counts)await archive(stats,env.ARCHIVE,now)
  if(stats)await sweep(stats,now).catch(error=>trouble('sweep',error))
  return counts
}

// The country the page is opened from, for the radio (src/radio/stations.js),
// which stays off where it needs rights the game does not have. It goes out
// in the page's own Server-Timing header, which the page reads with no
// request of its own. Cloudflare's guess, or where there is none, as when
// the page is served on this computer, ?country=GB to try another.
export function country(request,url){
  const code=String((request.cf?request.cf.country:url.searchParams.get('country'))??'').toUpperCase()
  return /^[A-Z0-9]{2}$/.test(code)?code:null
}

export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url),path=url.pathname
    if(telemetryPaths.has(path))return telemetry(request,env,ctx,path)
    if(path==='/errors')return errors(request,env,ctx)
    if(path.startsWith('/race/'))return race(request,env)
    if(path.startsWith('/courses/'))return community(request,env)
    if(path==='/crowd'||path==='/crowd/rooms')return crowd(request,env,url)
    const move=moved(request,env.HOME)
    if(move)return move
    const response=await serve(request,env,url,path)
    response.headers.set('X-Content-Type-Options','nosniff')
    response.headers.set('Referrer-Policy','strict-origin-when-cross-origin')
    if(path==='/'||path==='/index.html'){
      response.headers.set('Content-Security-Policy','frame-ancestors '+embedders)
      const place=country(request,url)
      if(place)response.headers.append('Server-Timing','country;desc='+place)
    }else{
      for(const [name,value] of Object.entries(guarded))response.headers.set(name,value)
    }
    return response
  },
  // On the schedule in the Worker config (triggers.crons): tend, above.
  async scheduled(controller,env,ctx){
    ctx.waitUntil(tend(env))
  }
}

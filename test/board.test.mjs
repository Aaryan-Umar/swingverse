import test from 'node:test'
import assert from 'node:assert/strict'
import {race} from '../worker/race.js'
import {fastest} from '../src/game/routes/course.js'
import {check,suggest} from '../src/game/routes/names.js'
import {readFileSync} from 'node:fs'
import {leaderboard,emptyBoard} from '../src/game/routes/board.js'
import {database} from './d1.mjs'

// The game's side of the board against the Worker's own handler, on a
// database in memory. `down` makes the paths it names unreachable.
function site(){
  const {db,sql}=database()
  const env={PLAY:db}
  const net={now:Date.UTC(2026,11,12,12),down:()=>false}
  globalThis.fetch=async(path,init={})=>{
    if(net.down(path))throw new TypeError('Failed to fetch')
    net.now+=1000
    // A browser adds these to a same-origin POST.
    const headers={...init.headers}
    if(init.body)Object.assign(headers,{Origin:'https://example.com','Content-Length':String(Buffer.byteLength(init.body))})
    return race(new Request('https://example.com'+path,{...init,headers}),env,net.now)
  }
  return {net,rows:()=>sql.prepare('SELECT board,name,time_cs FROM race_times ORDER BY board').all()}
}
// A finished run as the race hands it over: an even pace, slower than the floor.
const weight=fastest.map(f=>f+50),whole=weight.reduce((a,b)=>a+b)
const finished=time=>{let sum=0;return {time,splits:weight.map(w=>Math.round(time*(sum+=w)/whole))}}

test('board: a finished run goes on under a suggested name, which is kept for the next',async()=>{
  const {net,rows}=site()
  const board=leaderboard()
  await board.probe()
  assert.equal(board.name,'')
  const name=suggest()
  assert.deepEqual(check(name),{name})
  const run=finished(6000)
  const reply=await board.submit(name,run,'keyboard')
  assert.equal(reply.name,name)
  assert.equal(run.sent,true)
  assert.equal(board.name,name)
  assert.deepEqual(rows().map(r=>r.name),[name,name])
  // Changed moments later, the board asks for a few seconds' wait. Then it renames both entries.
  assert.equal((await board.rename('Rook One')).error,'busy')
  net.now+=8000
  assert.deepEqual(await board.rename('Rook One'),{name:'Rook One'})
  assert.equal(board.name,'Rook One')
  assert.deepEqual(rows().map(r=>r.name),['Rook One','Rook One'])
  // A filtered name is refused and the old one stays.
  net.now+=8000
  assert.deepEqual(await board.rename('www site'),{error:'name',reason:'link'})
  assert.equal(board.name,'Rook One')
  // The next run goes under the kept name.
  net.now+=60000
  assert.equal((await board.submit(board.name,finished(5000),'touch')).name,'Rook One')
  assert.deepEqual(rows().map(r=>[r.name,r.time_cs]),[['Rook One',5000],['Rook One',5000]])
})

test('board: a run the board could not take waits, and goes under a name changed meanwhile',async()=>{
  const {net,rows}=site()
  const board=leaderboard()
  await board.probe()
  net.down=path=>path==='/race/submit'
  const run=finished(6000)
  assert.deepEqual(await board.submit('Swift Heron',run,'keyboard'),{error:'offline',reason:undefined})
  assert.equal(board.status,'down')
  assert.equal(board.held.result,run)
  assert.equal(board.held.wanted,'Swift Heron')
  assert.equal(board.name,'Swift Heron')
  assert.deepEqual(rows(),[])
  // Renamed while it waits: there is nothing on the board to change yet, and the run takes the new name.
  assert.deepEqual(await board.rename('Rook Two'),{name:'Rook Two'})
  assert.equal(board.held.wanted,'Rook Two')
  // The board is back: sent as the board's own retry sends it.
  net.down=()=>false
  const {wanted,result,input}=board.held
  assert.equal((await board.submit(wanted,result,input)).name,'Rook Two')
  assert.equal(board.held,null)
  assert.deepEqual(rows().map(r=>r.name),['Rook Two','Rook Two'])
})

// Tab used to do nothing at all while the board was unavailable -- before
// the first probe answered, or on a site with no board -- because the
// action returned early on !board.available. It now opens the panel in
// every state, and the panel's empty words say which state it is.
test('board: an unavailable board still has words, for every state',async()=>{
  assert.deepEqual(emptyBoard(undefined,true),{text:'Loading…',action:null})
  assert.deepEqual(emptyBoard('none',false),{text:'No leaderboard on this site.',action:null})
  // No retry is offered where one could never succeed, even mid-load.
  assert.deepEqual(emptyBoard('none',true),{text:'No leaderboard on this site.',action:null})
  assert.deepEqual(emptyBoard('down',false),{text:'Can’t reach the leaderboard right now.',action:'again'})
  assert.deepEqual(emptyBoard('down',true),{text:'Loading…',action:null})
  assert.deepEqual(emptyBoard('stale',false),{text:'The game has been updated.',action:'reload'})
  assert.deepEqual(emptyBoard('stale',true),{text:'The game has been updated.',action:'reload'})

  // The states themselves, as a real board reaches them: unknown before
  // the first answer, 'none' when the site says it has no board.
  // Unavailable in both is exactly where Tab was silent. ('down' is
  // covered by the table above only: a down board keeps a retry timer
  // running, which would hold this test process open.)
  globalThis.fetch=async()=>({status:204,json:async()=>null})
  const absent=leaderboard()
  assert.equal(absent.status,undefined)
  assert.equal(absent.available,false)
  await absent.probe()
  assert.equal(absent.status,'none')
  assert.equal(absent.available,false)
  assert.equal(emptyBoard(absent.status,false).text,'No leaderboard on this site.')
})

test('board: Tab opens the panel whatever the board state, and it paints the words',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const panel=readFileSync(new URL('../src/game/routes/panel.js',import.meta.url),'utf8')
  // No availability gate in front of opening (or of Tab-again closing).
  assert.doesNotMatch(main,/leaderboard\(\)\{\s+if\(!board\.available\)return/)
  assert.match(main,/leaderboard\(\)\{\s+if\(panel\.showing\)\{/)
  // The panel renders the empty words from the board's own state, and a
  // site known to have no board is not fetched again on opening.
  assert.match(panel,/emptyBoard\(board\.status,!!loading\)/)
  assert.match(panel,/if \(board\.status !== 'none'\) fetchBoard\(\)\.then\(paint\)/)
  // Nor does that panel offer dead ends: no rename row, no held-run offer.
  assert.match(panel,/rename\.hidden = !named \|\| board\.status === 'none'/)
  assert.match(panel,/unsent\.hidden = !held \|\| !board\.available \|\| board\.status === 'stale'/)
})

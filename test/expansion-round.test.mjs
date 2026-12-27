import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createFreezeCapture,freezeReport} from '../src/freeze-capture.js'
import {trainState,trainCarSpan,boardingTrain,rideLocal,trainPrompt,PLATFORM_Y,
  STATION_U} from '../src/expansion/subway.js'
import {createInspectionState,inspectionTransition,inspectionPrompt,
  registerInspectionModel,inspectionModelReady} from '../src/expansion/inspection.js'
import {outfits,outfit,visibleOutfits,dress,NONE,HOOD,JACKET,GONE,
  MASKPINK} from '../src/player/wardrobe.js'

test('freeze capture is inert with Dev mode off, simulated hitch reports when on',async()=>{
  let observers=0
  class FakeObserver{constructor(){observers++}observe(){}disconnect(){}}
  assert.equal(createFreezeCapture({enabled:false,Observer:FakeObserver}),null)
  assert.equal(observers,0,'no observer constructed while off')
  let copied=''
  const cap=createFreezeCapture({enabled:true,Observer:FakeObserver,
    city:'Sunset City',
    context:()=>({position:{x:10,y:2,z:-30},mode:'swing',speed:18,yaw:1.2,
      nearby:['Harbor station · ride trains 40 m'],systems:{traffic:12}}),
    stats:()=>({frames:900,hitches:2,freezes:1,worst:250}),
    clipboard:{writeText:async t=>{copied=t}}})
  assert.equal(observers,1)
  cap.frame({ms:16,cpuMs:9,stepMs:4,renderMs:5})
  assert.equal(cap.simulate(250),true)
  const {ok,text}=await cap.copy()
  assert.equal(ok,true); assert.equal(copied,text)
  for(const want of ['Sunset City','250 ms frame','Harbor station',
    'Recent frame times','"x":10','mode=swing']) assert.match(text,new RegExp(want.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')))
  cap.stop()
  assert.match(freezeReport({}),/none captured yet/)
})

test('freeze capture takes buffered long tasks and stop disables it',()=>{
  let callback,observed,disconnected=false
  class FakeObserver{
    constructor(fn){callback=fn}
    observe(options){observed=options}
    disconnect(){disconnected=true}
  }
  const cap=createFreezeCapture({enabled:true,Observer:FakeObserver,city:'Sunset City'})
  // Buffered: tasks from before Dev mode was switched on are delivered
  // too, each stamped with when it happened.
  assert.deepEqual(observed,{type:'longtask',buffered:true})
  callback({getEntries:()=>[
    {duration:30,startTime:1000},
    {duration:420,startTime:12345,attribution:[{name:'script'}]}
  ]})
  assert.equal(cap.counts.longTasks,1,'only the long one')
  assert.match(cap.report(),/420 ms · script · at \+12\.3s/)
  assert.equal(cap.enabled,true)
  cap.stop()
  assert.equal(disconnected,true)
  assert.equal(cap.enabled,false)
  // A held reference records nothing after stop: no frames, no simulated
  // hitch, and a queued observer callback is ignored. The report of what
  // was captured stays readable.
  assert.equal(cap.frame({ms:300}),false)
  assert.equal(cap.simulate(300),false)
  callback({getEntries:()=>[{duration:500,startTime:20000}]})
  assert.deepEqual(cap.counts,{frames:0,hitches:0,longTasks:1})
  assert.match(cap.report(),/420 ms/)
  cap.stop()
})

test('freeze capture falls back where buffered longtask is refused',()=>{
  const seen=[]
  class PickyObserver{
    constructor(){}
    observe(options){
      seen.push(options)
      if(options.buffered)throw new Error('no buffered')
    }
    disconnect(){}
  }
  const cap=createFreezeCapture({enabled:true,Observer:PickyObserver})
  assert.deepEqual(seen,[{type:'longtask',buffered:true},{entryTypes:['longtask']}])
  cap.stop()
  class NoLongTask{
    constructor(){}
    observe(){throw new Error('unsupported')}
    disconnect(){}
  }
  const bare=createFreezeCapture({enabled:true,Observer:NoLongTask})
  assert.equal(bare.simulate(200),true,'frames still capture without longtask support')
  bare.stop()
})

test('trains can be boarded at a platform, ridden, and exited at another stop',()=>{
  const atHarbor=trainState(1,1)
  assert.equal(atHarbor.doors,true); assert.equal(atHarbor.u,STATION_U[0])
  const span=trainCarSpan(atHarbor,1)
  assert.ok(span.min<atHarbor.u&&span.max>atHarbor.u)
  const ride=boardingTrain({u:atHarbor.u-10,v:-6.4},PLATFORM_Y,
    [{state:atHarbor,dir:1}])
  assert.ok(ride,'boards from the correct platform')
  assert.equal(boardingTrain({u:atHarbor.u-10,v:6.4},PLATFORM_Y,
    [{state:atHarbor,dir:1}]),null,'wrong platform does not board')
  assert.equal(boardingTrain({u:atHarbor.u-10,v:-6.4},0,
    [{state:atHarbor,dir:1}]),null,'street level does not board')
  const moving=trainState(6+7,1)
  assert.equal(moving.doors,false)
  assert.equal(boardingTrain({u:moving.u,v:-6.4},PLATFORM_Y,
    [{state:moving,dir:1}]),null,'closed doors do not board')
  const mid=rideLocal(ride,moving)
  assert.ok(mid.u>STATION_U[0]&&mid.u<STATION_U[1],'rider moves through tunnel')
  assert.equal(mid.doors,false)
  const atSummit=trainState(6+15+1,1)
  const arrived=rideLocal(ride,atSummit)
  assert.equal(arrived.doors,true); assert.equal(arrived.station,1)
  assert.equal(ride.platformV,-6.4,'exit lands back on the platform side')
})

test('train prompt says board, exit and the actual next stop',()=>{
  const atHarbor=trainState(1,1)
  const ride=boardingTrain({u:atHarbor.u-10,v:-6.4},PLATFORM_Y,
    [{state:atHarbor,dir:1}])
  assert.match(trainPrompt({boardable:ride,nearest:'Harbor'}),
    /Train stopped at Harbor · Press Jump \(Space\) to BOARD · toward Foundry/)
  assert.match(trainPrompt({ride,state:atHarbor,nearest:'Harbor'}),
    /Doors open at Harbor · Press Jump \(Space\) to EXIT · Stay on for Summit Central/)
  const moving=trainState(6+7,1)
  assert.match(trainPrompt({ride,state:moving,nearest:'Harbor'}),
    /Riding toward Foundry · Next stop: Summit Central · Press Jump \(Space\) at a station to EXIT/)
  const atFoundry=trainState(6+15+6+15+1,1)
  assert.equal(atFoundry.doors,true)
  assert.match(trainPrompt({ride,state:atFoundry,nearest:'Foundry'}),
    /Doors open at Foundry · Press Jump \(Space\) to EXIT · Terminus/)
  // The other direction names its own next stop and destination.
  const west=trainState(13,-1) // between Foundry and Summit, westbound
  assert.match(trainPrompt({ride:{...ride,dir:-1},state:west,nearest:'Foundry'}),
    /Riding toward Harbor · Next stop: Summit Central/)
  assert.match(trainPrompt({nearest:'Summit Central'}),
    /Board a stopped train with Jump \(Space\)/)
})

test('inspection pick-up is first-person, reversible, and asset-swappable',()=>{
  const state=createInspectionState()
  assert.equal(inspectionTransition(state,{near:true,firstPerson:false,gripDown:true}),null)
  assert.match(inspectionPrompt(state,{near:true,firstPerson:false}),/first person \(V\)/)
  assert.equal(inspectionTransition(state,{near:true,firstPerson:true,gripDown:true}),'pickup')
  assert.match(inspectionPrompt(state,{}),/put it back/)
  assert.equal(inspectionTransition(state,{gripDown:true}),'putback')
  assert.equal(state.held,false); assert.equal(state.examined,1)
  assert.equal(registerInspectionModel(null),false)
  assert.equal(inspectionModelReady(),false)
})

test('Black Symbiote and Ghost-Spider join the customizer, existing suits retained',()=>{
  const black=outfit('black-symbiote'),ghost=outfit('ghost-spider')
  assert.ok(black&&ghost)
  assert.ok(outfit('symbiote')&&outfit('symbiotev2'),'existing symbiotes retained')
  assert.equal(black.suit.web,null); assert.equal(black.suit.material,'gloss')
  assert.ok(black.suit.scale>outfit('symbiote').suit.scale,'bigger white spider')
  assert.equal(ghost.suit.trim,'pink'); assert.equal(ghost.suit.hooded,true)
  assert.equal(new Set(outfits.map(o=>o.trousers)).size,outfits.length,
    'trousers colours stay unique')
  assert.ok(visibleOutfits(outfits,false).includes(ghost),'visible without Dev mode')
  assert.ok(!visibleOutfits(outfits,false).includes(black),
    'Black Symbiote is Dev Mode only; Symbiote V2 is the visible Symbiote')
  assert.ok(visibleOutfits(outfits,true).includes(black),
    'Black Symbiote kept for Dev Mode, not deleted')
  // Hood geometry is kept and painted for Ghost-Spider, GONE for others.
  const unit=hex=>[16,8,0].map(s=>((hex>>s)&255)/255)
  const dressed=(set,kind)=>{
    const source=Float32Array.from([...unit(0x888888),kind])
    const target=source.slice()
    dress(target,source,Uint8Array.from([NONE]),set,
      Float32Array.from([0,1.6,0]))
    return {rgb:[target[0],target[1],target[2]],kind:target[3]}
  }
  const hood=dressed(ghost,HOOD),jacket=dressed(ghost,JACKET)
  assert.notEqual(hood.kind,GONE,'ghost hood lining kept')
  assert.notEqual(jacket.kind,GONE,'ghost hood shell kept')
  assert.ok(hood.rgb[0]>.8&&hood.rgb[1]<.45,'pink lining')
  assert.ok(jacket.rgb[0]>.85&&jacket.rgb[1]>.85,'white hood shell')
  assert.equal(dressed(black,HOOD).kind,GONE,'plain suits still drop the hood')
  assert.equal(MASKPINK,41)
  // Pink design must reach the shader families, not just wardrobe data:
  // torso PRINT -> EMBLEMPINK (42), leg DENIM -> SUITLEGPINK (43),
  // Black Symbiote torso -> EMBLEMBLACK (44, scale 1.65 in shader).
  const torso=(set)=>{const s=Float32Array.from([...unit(0x888888),11]);const tg=s.slice();
    dress(tg,s,Uint8Array.from([NONE]),set,Float32Array.from([0,1.3,.1]));return tg[3]}
  const leg=(set)=>{const s=Float32Array.from([...unit(0x312e54),8]);const tg=s.slice();
    dress(tg,s,Uint8Array.from([NONE]),set,Float32Array.from([.1,.5,0]));return tg[3]}
  assert.equal(torso(ghost),42,'ghost torso pink emblem family')
  assert.equal(leg(ghost),43,'ghost leg pink web family')
  assert.equal(torso(black),44,'black symbiote oversized emblem family')
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  assert.match(layers,/EMBLEMBLACK\?1\.65/)
  assert.match(layers,/EMBLEMPINK\|\|kind==SUITLEGPINK\?vec3\(\.98,\.30,\.60\)/)
  const miles=readFileSync(new URL('../src/player/people/spidermiles.js',import.meta.url),'utf8')
  assert.match(miles,/function hair\(table, up = true\)/,'ghost hood shell always cut, shown live')
  const props=readFileSync(new URL('../src/expansion/props.js',import.meta.url),'utf8')
  assert.match(props,/function addNyc/,'LOD chunk failure cannot crash props')
})

test('expressive lenses have their own persisted toggle, default off',()=>{
  const layers=readFileSync(new URL('../src/player/layers.js',import.meta.url),'utf8')
  const player=readFileSync(new URL('../src/player/index.js',import.meta.url),'utf8')
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(layers,/uniform float expressiveLenses;/)
  assert.match(layers,/1\.\+.*expressiveLenses/,'amplification only when gated on')
  assert.match(player,/expressiveLenses:u\(0\)/,'default off')
  assert.match(player,/setExpressiveLenses\(on\)/)
  assert.match(main,/setExpressiveLenses\?\.\(expansionSettings\.expressiveLenses\)/)
  assert.doesNotMatch(main,/setExpressiveLenses\?\.\(expansionSettings\.devMode\)/,
    'independent of Dev Mode')
})

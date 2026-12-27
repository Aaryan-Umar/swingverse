// Cue sheet shared by the in-game listener and the offline audio recorder.
import { clips, river, rose, rosePitch } from './clips.js'
import { services, pitch, railY, trains, halt, period } from '../world/rail/route.js'
import { sailings } from '../world/river/lines.js'
import { rests as perches } from '../world/loft/flight.js'

// The score runs in half-time at 144, in sixteen eight-bar phrases.
export const bar = 240/144
export const song = 128*bar
// The quartet's own tune keeps its 48 seconds, whatever the score does.
export const session = 48
export const guard = .1
// The score is recorded and played a phrase to a file (phrases.js).
export const phrase = 8*bar
export const starts = { music: guard }
// Two overdubs ride on the score, eight bars each: one for a swing at speed, and
// the drums for the peak of a run, which come last in the bank.
export const drive = 8*bar
export const durations = { ...clips, lift: 8*bar, ...river, ...rose, drive }
let cursor = 0
for (const [name, seconds] of Object.entries(durations)) {
  starts[name] = cursor + guard
  cursor += seconds + 2 * guard
}
// Seconds in a file: each of the score's phrases, and the city's one sheet.
export const lengths = { music: phrase + guard * 2, city: cursor }

function cycle(t,d) {
  const offset = t-Math.floor(t/d)*d
  // Roundoff at non-integral cue periods can put the read head a
  // fraction of a sample outside its loop.
  return offset<0 || offset>=d ? 0 : offset
}
const near = (d, radius) => radius / Math.hypot(radius, d)
const clamp = x => Math.min(1, Math.max(0, x))

// --- FP realism audio (2026-12-26 deferred list) ---------------------
// Pure helpers, unit-tested in test/fp-realism.test.mjs. All layers
// reuse clips already in the sheet -- no new binary assets.
// Rope creak: the tension bed pitched by line load, low and slow
// slack, tighter and higher as the line takes weight.
export const creakRate = tension => .42+.95*clamp(tension)
export const creakGain = tension => .085*clamp(tension)**2
// Heartbeat under low health (health 0..1, absent = full): rate and
// level rise as health falls; silent above the threshold.
export function heartbeat(health){
  if(!Number.isFinite(health)||health>=.35) return null
  const severity=clamp(1-health/.35)
  return {bpm:58+64*severity,gain:.05+.11*severity}
}
// Ambience duck: underground (subway, tunnels) the street bed drops
// away; the train bed (already placed) takes its place. Depth is
// the signal the cue sheet already has; street level = 1.
export const ambienceDuck = y => y<-3?.32:y<-.5?.32+.68*clamp((y+3)/2.5):1
// Footstep surface at a point: steel grates/platforms underground
// and at the known grate spots, gravelly scuff on rooftops, tar on
// the street. Wet streets (state.wet, when wired) soften and slap.
export function surfaceAt(x,y,z){
  if(y<-3) return 'steel'
  if((z<2&&z>-9&&x<1&&x>-3.5)||(x>16&&x<22&&Math.min(Math.abs(z-12),Math.abs(z+18))<1.6))
    return 'steel'
  if(y>6) return 'roof'
  return 'tar'
}
const vents = [[5,17],[-9,14],[-10,-16],[7,-12],[25,20],[34,-25]]
// Semitones above the pencil's Eb. Trace the opening guitar figure.
// Listen to a few of the vehicles in the 30-second light cycle. Place
// the Doppler midpoint at their approximate passing times in the street.
const passes = [
  // sound, midpoint, x, z, vx, vz, rate
  ['cab',    1.5,    0, 37, 7.4,   0,1.01],
  ['cab',    7.3,   -4,-40, 7.4,   0, .96],
  ['truck', 16.4,   58, -4,   0,-7.4, .98],
  ['cab',   17.9,  -24,  0,   0,-7.4,1.05],
  ['truck', 12.1,  -24,109,   0,-7.4,1.03],
  ['cab',   18.0, -113,139,   0, 7.4, .92],
  ['truck', 16.6,   48,202,   0, 7.4, .91],
  ['cab',    3.8,  171,181,-7.4,   0, .89],
  ['cab',    5.9,  -58,-44,-7.4,   0,1.04],
  ['cab',    4.3,  108, 33,-7.4,   0, .97],
  ['cab',    2.3, -111, 37, 7.4,   0,1.03],
]

// Other incidental sounds run independently of the score and trains.
const street = [
  // sound, first, period, x, z, radius, level, rate, vx, vz, y
  ['horn',   3.2,  38.7, -29, 33, 39,.191, .99],
  ['toot',  16.1,  34.2,  53,-44, 37,.21, 1.07],
  ['toot',  34.3,  47.5,  27, 35, 37,.165, .91],
  ['horn',   7.5,  41.3,-111,183, 31,.16,  .91],
  ['toot',  23.1,  64.6, 135,109, 36,.16, 1.03],
  ['siren', 19.2,  67.6, -91, 37,105,.135,1,      0,-13],
  ['ferry', 39.7,  53.1,  74,-172,150,.122,1,    -3,  0],
  ['chirp', 17.7,  29.3,  31, -6, 19,.122,1,      0,  0, -.8],
  ['leaves', 2.4,  11.2,  22,  5, 16,.105,1,      3,  2,-2.4],
  ['leaves', 6.7,  13.3,  -8,-14, 16,.091,.92,    2,  3,  .2],
  ['coo',     .9,  12.9,  -9, 21, 10,.229, .99,   0,  0, 2.1],
  ['coo',    9.8,  22.3,-6.5,-29, 10,.155,1.07,   0,  0,  .7],
  ['coo',   23.6,  30.7,  16,-24, 10,.171, .94,   0,  0,  .7],
]
const flights = [
  // Takeoffs and landings of the two homing pigeons.
  [4.8,-6.36,2.68,20.07,3.4,1.54,-6.43],
  [10.2,-6.6,3.7,-20.3,-2.4,-2.22,-5.68],
  [27.2,-10.2,.36,-28.83,2.4,2.22,5.68],
  [32.6,-1.5,4.9,10.8,-3.24,-1.48,6.18],
]

// The moving platform clock includes both station approaches. Inside
// the original district the same services run on the same grid.
function rail(t,x,y,z,place,borough) {
  if (Math.abs(z+42)>202 || y>197) return 0
  let rumble=0
  for (const [i,train] of trains(t,borough).entries()) {
    const {line,dwell,w,vx,direction:dir,z:sz}=train
    const service=services[line]
    const center=train.x+Math.min(w/2,Math.max(-w/2,x-train.x))
    const away=Math.hypot(z-sz,y+1.4-railY)
    const d=Math.hypot(x-center,away)
    if (d>=191) continue
    const id='car'+i+'.'
    const fade=clamp((191-d)/99)
    const pace=clamp(Math.abs(vx/service.vx))
    const rolling=Math.sqrt(pace)
    rumble=Math.max(rumble,fade*near(d,22)*rolling)
    for (const end of [-1,1]) {
      const sx=center+dir*end*14
      const doppler=.0036*vx*(sx-x)/Math.hypot(sx-x,away,10)
      const rate=(.64+.34*rolling)*(1+.013*end)-doppler
      const time=t*(1+.013*end)*.98+i*1.6
      place(id+end,'railBody',time+end*1.97,sx,-4,sz,23,.443*fade*(.081+.919*rolling),rate,true)
      place(id+'m'+end,'railMetal',time+end*2.76,sx,railY,sz,13,.353*fade*pace,rate,true)
    }
    // The light whine under the starting roofs, then a lower, longer
    // brake note and a short hydraulic exhalation at the platform.
    const curve=cycle(t-service.t-8.3,period)
    if (curve<clips.squeal && Math.abs(train.x)<110)
      place(id+'curve','squeal',curve,train.x+dir*(w/2-34),-5,sz,19,.174*fade)
    if (pace<1) {
      const arrival=dwell-d/343
      const brake=(arrival+3.24)*.838
      if (brake>=0 && brake<clips.squeal)
        place(id+'brake','squeal',brake,center,-5,sz,14,.16*fade,.838)
      place(id+'idle','hvac',t*.87+i,center,-3.6,sz,13,.13*fade*(1-pace),.87,true)
      function oneShot(clip,start,volume,rate) {
        const age=(arrival-start)*rate
        if (age>=0 && age<clips[clip])
          place(id+start,clip,age,center,-3.8,sz,13,volume*fade,rate)
      }
      oneShot('release',.62,.15,.73)
      oneShot('pencil',14.46,.129,.94)
      oneShot('pencil',14.91,.118,.79)
      oneShot('spool',15.6,.119,.65)
      oneShot('steel3',16.89,.116,.81)
      const start=(arrival-halt+.37)*.55
      if (start>=0 && start<clips.spool)
        place(id+'start','spool',start,center,-4.7,sz,9,.105*fade,.55)
    }
    // A receding wheelset still sounds a moment after it passes the
    // joint. Measure travel since crossing, with one joint per 36m.
    if (pace<.25 || d>94) continue
    for (let k=0;k<service.cars.length*2;k++) {
      const axle=train.x+dir*(w/2-Math.floor(k/2)*pitch-(k%2?15.55:3.05))
      const travel=cycle(axle*dir,36)
      const seam=axle-dir*travel
      const distance=Math.hypot(x-seam,away)
      if (distance>=87) continue
      const rate=(.68+.32*pace)*(.96+.075*Math.sin(k*7.2+seam))
      const age=(travel/Math.abs(vx)-distance/343)*rate
      const name=k%2?'railClack2':'railClack'
      if (age<0 || age>=clips[name]) continue
      const level=.32*clamp((87-distance)/29)*clamp((pace-.25)*1.5)
      place(id+'joint'+k,name,age,seam,railY,sz,13,level,rate)
    }
  }
  return rumble
}

function waterfront(ships,t,x,y,z,immersion,pan,place) {
  const edge=Math.max(0,z+135,-662-z)
  if (edge>294) return
  const height=y+23.6
  const distance=Math.hypot(edge,height)
  if (distance<126) {
    const surf=near(distance,24)*clamp((126-distance)/55)
    pan('lapL','shore',t,.191*surf,-.67,1,true)
    pan('lapR','shore',t*1.083+4.76,.188*surf,.69,1.083,true)
    pan('depth','under',t,(.067+.28*clamp(immersion-.18))*clamp(1-Math.abs(height)/2.7),0,1,true)
  }
  for (const {id,index,x:sx,z:sz,vx,halfLength,ferry} of sailings(t,ships)) {
    const stern=sx-Math.sign(vx)*halfLength*.72
    const d=Math.hypot(x-stern,z-sz,height)
    if (d<142) {
      const activity=clamp((142-d)/65)
      const rate=(ferry?.99:.79)+index*.054+vx*(x-stern)/Math.max(3,d)/343
      place('prop'+id,'propeller',t+.716*id,stern,-21.4,sz,23,.259*activity,rate,true)
      place('wake'+id,'shore',t+id,stern,-22.2,sz,11,.216*activity,1.16,true)
    }
    if (ferry && d<351) {
      const rate=1-index*.108
      const age=cycle(t-39.7-id*23.7-d/343,77.8+7.4*index)*rate
      if (age<clips.ferry)
        place('horn'+id,'ferry',age,sx,-14,sz,109,.214*clamp((351-d)/93),rate)
    }
  }
}

// "After Hours" — the quartet's tune, 16 bars at 80 with a pickup, on its
// own clock. The piano answers a low tenor below the guitar. Quarter
// note, articulation, concert pitch, touch. Turn falls a whole tone.
export const afterHours = [
  [.61,'Grace',56,.59], [1.07,'Lean',60,.76], [2.52,'Fall',53,.63],
  [4.52,'Piano',67,.55], [5.08,'Piano',62,.4], [6.57,'Brush',0,.19],
  [7.08,'Grace',52,.43], [7.63,'Grace',56,.58], [8.11,'Lean',55,.74],
  [9.58,'Piano',63,.52], [10.06,'Piano',67,.49],
  [11.04,'Grace',60,.56], [11.59,'Grace',56,.46], [12.09,'Fall',58,.81],
  [13.56,'Piano',61,.59], [14.12,'Piano',60,.52], [14.59,'Piano',65,.58],
  [16.55,'Brush',0,.2], [17.61,'Piano',68,.47], [17.66,'Piano',63,.4],
  [19.57,'Grace',56,.53], [20.08,'Turn',58,.72], [21.62,'Lean',53,.46],
  [22.77,'Piano',65,.59], [23.52,'Piano',61,.41],
  [24.55,'Brush',0,.24], [25.12,'Grace',55,.52], [25.59,'Grace',56,.65],
  [26.06,'Turn',58,.74], [27.11,'Lean',55,.58],
  [28.53,'Piano',61,.4], [28.57,'Piano',65,.53], [30.54,'Brush',0,.21],
  [31.52,'Grace',52,.47], [32.09,'Fall',53,.77], [34.6,'Piano',67,.53],
  [35.08,'Piano',63,.46], [36.51,'Piano',61,.58], [36.56,'Piano',68,.47],
  [38.57,'Grace',53,.49], [39.08,'Grace',55,.56], [39.62,'Grace',58,.71],
  [40.11,'Lean',63,.81], [41.57,'Brush',0,.22], [42.09,'Turn',56,.62],
  [43.59,'Piano',63,.49], [44.06,'Piano',61,.52], [44.61,'Piano',65,.61],
  [45.58,'Grace',56,.53], [46.08,'Lean',55,.72], [47.57,'Grace',58,.58],
  [48.1,'Fall',60,.8], [49.63,'Piano',67,.54], [50.13,'Piano',63,.45],
  [50.56,'Brush',0,.22], [51.61,'Grace',55,.52], [52.05,'Turn',58,.76],
  [53.58,'Lean',56,.53], [54.56,'Piano',64,.6], [55.12,'Piano',70,.4],
  [56.07,'Piano',72,.49], [56.6,'Piano',65,.49], [57.59,'Brush',0,.21],
  [58.07,'Fall',56,.7], [59.69,'Grace',53,.51], [60.07,'Lean',58,.72],
  [61.56,'Piano',65,.44], [62.06,'Piano',61,.4], [62.58,'Piano',67,.47],
].map(([q,take,key,touch])=>({
  at:.21+.75*q, touch, rate:2**((key-rosePitch[take])/12),
  window:take==='Brush'?null:'room'+take, radio:'fm'+take,
  offset:take==='Piano'?1.06:take==='Brush'?-1.42:0,
}))

function roseRoom(time,x,y,z,place) {
  const roof=y>0
  const sx=roof?101.2:122.14, sy=roof?26.38:-17.48, sz=roof?134.85:141.9
  const d=Math.hypot(x-sx,y+1.4-sy,z-sz)
  const range=roof?12.75:10
  if (d>range+2) return 0
  // The monitors face the painted record. Attenuate sharply behind
  // the wall, and reach silence before dropping any still-ringing keys.
  const edge=clamp((range-d)/(roof?4.75:6))
  const front=.12+.88*clamp(x-sx+1)
  const level=(roof?.35:.286)*front*edge*edge*(3-2*edge)
  for (const [i,note] of afterHours.entries()) {
    const age=cycle(time-note.at,session)*note.rate
    const name=roof?note.radio:note.window
    if (name && age<rose[name]) {
      const side=roof?note.offset:0
      place(name+i,name,age,sx,sy,sz+side,roof?6.45:4.6,level*note.touch,note.rate)
    }
  }
  return edge
}

// submit(id, sample, seconds into sample, playback rate, loop, L, R).
// Coordinates follow the orbit camera, looking down -Z at zero yaw.
// placed: whether the cues placed on this map's own shore, river, rail
// and bridge play (false on a map they do not belong to).
export function createScene() {
  let previous = -Infinity, step = 0, steps = [], hits = []
  let lastMode, lastHand, lastAge, lastMark, cast = 0, lift = 0, drums = 0
  let lastAct, lastVy = 0, swoop = -Infinity, scrape = 0, lastPullAge = Infinity
  let flutter = -Infinity
  let sleeve = 0, travel = 0
  let entry = -Infinity, lastStroke = -Infinity
  let prevYaw = null, lastRustle = -Infinity, nextBeat = -Infinity
  const ships=[]
  const disturbed = new Map()
  return function cue({ t,scoreTime,x,y=0,z,yaw=0,foot=0,speed=0,wind=.5,
    mode='ground',age=0,impact=0,vy=0,hand=0,tension=0,mark=0,borough=false,
    crossing=false,stroke=0,immersion=0,splash=0,splashAge=Infinity,act=null,peak=0,placed=true,fp=0,train=0,
    pullQuality=0,pullAge=Infinity,
    // Optional hooks (play.js listen()): health 0..1 for the
    // heartbeat, wet 0..1 rain-wet streets for footstep slap.
    health=1,wet=0 }, submit) {
    // First person hears the body close: wind, rope tension and the
    // web cast sit at the ear instead of across the boom's distance.
    // Continuous layers (wind, tension) take the full boost; cast
    // transients take less -- snap/spool/whip peak at -3dB in the
    // sheet and land within 44ms of each other, so at 1.5x their
    // louder channel alone could sum past full scale before the
    // wind and score are counted. The master limiter downstream
    // (sound.js) is a backstop for that sum, not headroom to spend.
    const nearEar=1+.5*clamp(fp), nearCast=1+.3*clamp(fp)
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const swim = mode==='swim'
    const submerged = crossing ? clamp((immersion-.81)*1.66) : 0
    function pan(id,name,age,level,side,rate=1,loop=false) {
      const angle = (1+side)*Math.PI/4
      if (name!=='under' && name!=='splash') level*=1-.76*submerged
      submit(id,name,loop?cycle(age,durations[name]):age,rate,loop,level*Math.cos(angle),level*Math.sin(angle))
    }
    function place(id,name,age,sx,sy,sz,radius,level,rate=1,loop=false) {
      const dx = sx-x, dz = sz-z
      const d = Math.hypot(dx,sy-y-1.4,dz)
      const side = .87*(dx*cos-dz*sin)/Math.hypot(3,d)
      pan(id,name,age,level*near(d,radius),side,rate,loop)
    }

    const delta = t-previous
    if (delta<0 || delta>.55) {
      steps = []; hits = []; step = cast = lift = drums = 0
      sleeve = travel = 0
      lastMode = lastHand = lastAge = lastAct = undefined
      lastVy = scrape = 0; swoop = -Infinity
      prevYaw = null; lastRustle = nextBeat = -Infinity
      disturbed.clear()
      entry = flutter = lastStroke = -Infinity
    }
    const streetX = x+41-cycle(x+70,82)
    const streetZ = 35+74*Math.round((z-35)/74)
    const edge = Math.min(Math.abs(streetX-x),Math.abs(streetZ-z))
    const air = .73 + .43*near(edge,16)
    const high = clamp((y-33)/274)
    const offshore=crossing&&placed?clamp(Math.min(-135-z,z+662)/93):0
    const bridge=placed?near((x+z+252)*.707,21):0
    // Underground the street ambience ducks away (ambienceDuck);
    // indoors at street level has no signal in the cue sheet yet.
    const duck = ambienceDuck(y)
    const city = air*near(19+y,36)*(1-offshore*(.87-.67*bridge))*duck
    pan('sideA','cityA',t,.177*city,-.71+.15*sin,1,true)
    pan('sideB','cityB',t,.159*city,.68+.15*sin,1,true)
    // On the towers, a second gust moves across the opposite ear as
    // the camera turns. Street canyons have less influence up here.
    const gust=(.079 + wind*.062 + Math.min(4,speed)*.009)*air*duck
    pan('gust','wind',t,gust*(1-high)+high*(.114+.087*wind),.53*cos,1,true)
    if (high>0) pan('aloft','wind',t*.826+6.28,(.073+.109*wind)*high,-.72*cos+.23*sin,.826,true)
    for (const [i,[sx,sz]] of vents.entries()) {
      const rate = .91+i*.033
      const fade = clamp((56-Math.hypot(sx-x,y,sz-z))/30)
      if (fade>0) place('fan'+i,'hvac',t*rate+i*1.7,sx,sx>22?-1.8:.7,sz,2,.118*fade,rate,true)
    }
    for (const [i,[name,mid,sx,sz,vx,vz,rate]] of passes.entries()) {
      const dt = cycle(t-mid+15,30)-15
      const age = dt*rate+.5*clips[name]
      if (age<0 || age>=clips[name]) continue
      const fade = clamp((102-Math.hypot(x-sx,z-sz,y+18))/45)
      if (fade>0) place('traffic'+i,name,age,sx+vx*dt,-18,sz+vz*dt,29,.22*fade,rate)
    }
    for (const [i,[name,start,period,sx,sz,radius,level,rate,vx=0,vz=0,sy=-18]] of street.entries()) {
      if (crossing && name==='ferry') continue
      const age = cycle(t-start,period)
      if (age*rate>=clips[name]) continue
      place('alley'+i,name,age*rate,sx+vx*age,sy,sz+vz*age,radius,level,rate)
    }
    for (const [i,[start,sx,sy,sz,vx,vy,vz]] of flights.entries()) {
      for (const bird of [0,1]) {
        const age = cycle(t-start-bird*(i<2?.48:.9),52)
        const rate = 1+bird*.08
        if (age*rate<clips.wings)
          place('bird'+i+bird,'wings',age*rate,sx+vx*age-bird,sy+vy*age,sz+vz*age,5,.222,rate)
      }
    }
    for (const [i,[sx,sy,sz]] of perches.entries()) {
      const d = Math.hypot(x-sx,z-sz)
      const radius=perches[i][7]??.95
      if (!disturbed.has(i) && d<radius && y>sy-1.88 && y<sy+.49) {
        const audible = t-flutter>.75
        disturbed.set(i,{start:t,audible})
        if (audible) flutter=t
      }
      const bird = disturbed.get(i)
      if (!bird) continue
      const elapsed = t-bird.start, rate = 1.13+.06*Math.sin(i)
      if (elapsed>4.5 && d>radius+1.2) disturbed.delete(i)
      if (bird.audible && elapsed*rate<clips.wings)
        place('perch'+i,'wings',elapsed*rate,sx,sy+elapsed*2,sz,4,.183,rate)
    }

    const rumble = placed ? rail(t,x,y,z,place,borough) : 0
    if (crossing && placed) waterfront(ships,t,x,y,z,immersion,pan,place)

    // Small variations follow actual animation contacts. Keep a footfall
    // at the point of contact while the listener moves away from it.
    if (foot && !swim && speed>.14 && t!==previous) {
      // Surface by place (surfaceAt): steel underground/grates,
      // gravel scuff over tar on rooftops, tar on the street;
      // rain-wet streets slap softer and lower (wet hook).
      const surface = surfaceAt(x,y,z)
      const run = clamp((speed-1.6)/7)**.65
      const n = ++step
      const rate = (.96 + run*.15 + .059*Math.sin(n*2.94) - foot*.027)
        *(surface==='roof'?.88:1)*(1-.1*clamp(wet))
      const sample = (surface==='steel'?'steel':'tar')+(1+((n*3+Math.floor(n/5))%7))
      const level = (.235+run*.052)*(.95+.09*Math.cos(n*3.9))
        *(surface==='steel'?1.12:surface==='roof'?.82:1)
      const hit = (clip,delay,gain) => steps.push({clip,time:t+delay,side:-foot,x,z,rate,gain})
      hit(sample,0,level)
      if (surface==='roof') hit('scuff'+(1+n%3),.012,level*.4)
      if (wet>.15) hit('scuff'+(1+(n+1)%3),.03,level*.3*clamp(wet))
      if (n%3 || run>.55) hit('cloth'+(1+n%4),.062,level*.26)
      if (n%7===2) hit('scuff'+(1+n%3),.076,level*.32)
    }
    steps = steps.filter(e=>{
      const age = (t-e.time)*e.rate
      if (age>=clips[e.clip]) return false
      if (age>=0) {
        const side = .1*e.side + .2*((e.x-x)*cos-(e.z-z)*sin)
        pan(e.clip+e.time,e.clip,age,e.gain,Math.max(-.55,Math.min(.55,side)),e.rate)
      }
      return true
    })

    // Attack transients follow changes in the motor.
    // A held cast button can move through many anchors in a single arc.
    const swing = mode==='swing'
    const start = mode!==lastMode || age<lastAge || (swing && hand!==lastHand)
    const speedInAir = mode==='ground' || swim ? 0 : speed
    const fast = clamp((speedInAir-5)/39)
    const plunge = clamp((speedInAir-39)/69)
    const shot = (clip,delay,gain,side=0,rate=1)=>{
      hits.push({clip,time:t+delay,gain,side,rate})
    }
    if (crossing && t!==previous) {
      const contact=splash>0 && splashAge!=null && splashAge<.14
      if ((contact || (swim && start && age<.1)) && t-entry>.28) {
        const force=clamp((splash||impact)/27)
        entry=t
        shot('splash',0,.21+.31*force,0,1.19-.31*force)
        shot('stroke2',.088,.13+.081*force,-.52,.91)
        shot('stroke1',.126,.137+.089*force,.51,1.08)
      }
      if (swim && stroke && t-entry>.2 && t-lastStroke>.14) {
        lastStroke=t
        const slap=.107+.112*clamp(speed/7)+.022*Math.sin(t*4.62)
        shot(stroke>0?'stroke1':'stroke2',0,slap,-.31*stroke,.96+.104*Math.sin(7.6*t))
      }
    }
    if (mark>lastMark && delta>=0) {
      // The pitched note for a checkpoint is the bell; this is its tick.
      const sign = mark%2 ? 1 : -1
      shot('flick',0,.207,-.27*sign,1+.054*sign)
    }
    lastMark=mark
    if (start && age<.25 && t!==previous) {
      if (lastMode==='swing') shot('release',0,.31*nearCast,-.24*lastHand,1+.057*Math.sin(cast*4.2))
      const pull = clamp(speed/35)
      switch (mode) {
        case 'swing': {
          const pitch = 1+.084*Math.sin(++cast*2.41)
          shot('snap',0,(.44+.13*plunge)*nearCast,-.14*hand,pitch)
          shot('spool',.023,(.25+.091*plunge)*nearCast,-.27*hand,pitch+.04)
          shot('whip',.044,(.28+.096*plunge)*nearCast,-.47*hand,pitch-.07)
          if (plunge>.1) shot('whip',.101,.29*plunge*nearCast,.24*hand,pitch*.61)
          if (lastMode==='ground') shot('jump',.037,.23)
          break
        }
        case 'jump': shot(lastMode==='swim'?'stroke2':'jump',0,.285,0,.97+pull*.17); break
        case 'land': {
          // A light step, a crouch, then the whole body takes a hard one.
          const hard=clamp((impact-24)/30)
          shot(impact>12?'land2':'land',0,.24+.27*clamp(impact/18),0,1-.13*hard)
          if (impact>9) shot('cloth'+(1+cast%4),.05,.1+.12*clamp(impact/30),.2)
          if (hard>0) shot('land',.021,.17+.2*hard,-.18,.71)
          break
        }
        case 'wall': shot('scuff2',0,.34); shot('cloth2',.08,.16); break
        case 'vault': shot('tar3',0,.22); shot('jump',.09,.29,.14,1.14); break
      }
    }
    // Cloth flaps more often as the airspeed rises. Space strokes
    // by metres travelled so low frame rates don't lose the rhythm.
    if (plunge>.02) {
      travel+=speedInAir*Math.max(0,Math.min(.12,delta))
      if (travel>51+19*Math.sin(sleeve*4.1)) {
        travel=0
        sleeve++
        shot('cloth'+(1+sleeve%4),0,.139*plunge,sleeve%2?.59:-.53,1.13+.26*plunge)
      }
    } else travel=0
    // Flourishes of the figure: a shoulder roll over the roof, a hand
    // slapped down beside the shoes, the jacket going round in the air.
    if (act!==lastAct && act && t!==previous) {
      const turn=1+.07*Math.sin(cast*3.1+step)
      if (act==='roll') {
        shot('cloth3',.07,.25,-.3,.84*turn)
        shot('scuff1',.15,.24,.21,.93*turn)
        shot('cloth1',.27,.2,.34,.9)
        shot('tar2',.47,.2,-.12,.88)
      } else if (act==='three') {
        shot('tar5',.05,.25,-.33,.74)
        shot('scuff3',.09,.2,.28,.82)
      } else if (act==='skid') shot('scuff2',0,.3,0,.8)
      else if (act==='point') {
        // A short line thrown flat and hauled in at once: tighter and
        // higher than a swing's cast, with the reel running under it.
        const pitch=1.31+.06*Math.sin(++cast*2.41)
        shot('snap',0,(.4+.1*plunge)*nearCast,-.2*hand,pitch)
        shot('whip',.02,.3*nearCast,.3*hand,pitch+.2)
        shot('spool',.03,.33*nearCast,-.1*hand,1.22)
      } else if (act==='zip') {
        // A dash with no line: the air torn past her and the jacket
        // snapping flat behind.
        const pitch=1.06+.06*Math.sin(++cast*2.41)
        shot('whip',0,(.3+.1*fast)*nearCast,.3*hand,pitch)
        shot('cloth2',.02,.22,-.3*hand,1.28)
        shot('cloth4',.09,.14,.36*hand,1.12)
      } else if (act==='corner') {
        // The line comes round the brick with her weight on it.
        shot('whip',0,(.3+.1*fast)*nearCast,-.5*hand,.58)
        shot('scuff'+(1+cast%3),.05,.12,-.6*hand,1.4)
        shot('cloth'+(1+cast%4),.08,.2,.3*hand,.9)
      } else if (act==='launch') {
        // Both shoes off the ledge and the jacket snapping straight.
        shot('release',0,.26*nearCast,0,.8)
        shot('cloth2',.03,.24,-.3,1.3)
        shot('whip',.05,(.2+.1*fast)*nearCast,.2,.7)
      } else {
        const gain=.13+.11*fast
        shot('cloth2',.03,gain,-.44,1.22*turn)
        shot('whip',.06,.72*gain,.12,.56*turn)
        shot('cloth4',act==='twist'?.24:.2,gain,.47,1.34*turn)
        if (act!=='twist') shot('cloth1',.37,.8*gain,-.2,1.1)
      }
    }
    lastAct=act
    // Shoes dragging to a stop, for as long as the slide lasts.
    if (act==='skid') {
      scrape+=speed*Math.max(0,Math.min(.12,delta))
      if (scrape>1.3) {
        scrape=0
        const n=++step
        shot('scuff'+(1+n%3),0,.13+.11*clamp(speed/9),n%2?.22:-.2,.72+.09*Math.sin(n*2.3))
      }
    } else scrape=0
    // The air folds over at the bottom of a fast arc as the fall turns
    // into a climb under the line.
    if (swing && tension>.3 && lastVy<0 && vy>=0 && speedInAir>26 && t-swoop>.5 && t!==previous) {
      swoop=t
      const depth=clamp((speedInAir-26)/40)
      shot('whip',0,.1+.15*depth,.3*hand,.47-.07*depth)
      shot('cloth'+(1+cast%4),.04,.09+.1*depth,-.4*hand,.78)
    }
    // The timed pull was silent: a tap at the low point reels line in
    // and drives the legs through, but its only tells were a pose yank
    // and at most 2.4 degrees of field, so a weak pull and a perfect
    // one felt the same. The reel answers now, louder and tighter
    // (higher rate) the better the timing, with the air torn after it.
    // A fresh pull is the one tick pullAge falls back to 0 (strand.js
    // sets it; a tap under .12 quality is not spent and never resets
    // it), so the age comparison fires once per catch and a repeated
    // cue at the same t cannot refire it. The near-zero bound keeps a
    // stale age first seen mid-swing (sound starting, a resume) from
    // reading as a fall from the initial Infinity.
    if (swing && pullAge<.05 && pullAge<lastPullAge && pullQuality>=.12 && t!==previous) {
      const q=clamp(pullQuality)
      shot('spool',0,(.14+.28*q)*nearCast,-.27*hand,1.02+.38*q)
      shot('whip',.032,(.05+.17*q)*nearCast,-.4*hand,.78+.34*q)
    }
    lastPullAge=pullAge
    lastVy=vy
    lastMode=mode; lastHand=hand; lastAge=age
    hits = hits.filter(e=>{
      const when = (t-e.time)*e.rate
      if (when>=durations[e.clip]) return false
      if (when>=0) pan(e.clip+e.time,e.clip,when,e.gain,e.side,e.rate)
      return true
    })
    // Let the higher whistle keep rising to terminal speed. The air
    // shifts down in register as the line takes up the load and the
    // descent flattens into the bottom of a swing.
    const dive = clamp(-vy/92)
    const tug = swing?clamp(tension):0
    const load = tug*near(vy,24)*plunge
    const flow = (.261*fast+.173*plunge)*nearEar
    pan('windL','rush',t,flow,-.69,.76+.26*fast+.34*plunge-.29*load,true)
    pan('windR','rush',t+3.515,flow+.079*dive*nearEar,.65,.81+.31*fast+.49*plunge-.35*load,true)
    if (plunge>0) {
      pan('pressure','rush',t+5.28,(.205*plunge+.35*load)*nearEar,.17*hand,.66-.18*load,true)
      pan('shear','rush',t+1.76,.237*plunge*dive*nearEar,-.37*sin,1.33+.66*plunge,true)
    }
    pan('pull','tension',t,(.146*tug+.126*load)*nearEar,-.28*hand,.85+.35*tug+.33*load,true)
    // Rope creak under load: a second, lower tension bed whose
    // pitch climbs with the line's tension (creakRate), at the web
    // hand's ear. Only while the line is really working.
    if (swing && tug>.22)
      pan('creak','tension',t*1.37+2.9,creakGain(tug)*nearEar,
        -.34*hand,creakRate(tug),true)
    // Fabric rustle on a fast turn of the body/head: the suit and
    // jacket shift. Yaw rate from the cue sheet's own yaw, throttled
    // so a spin rustles in strokes, not a loop.
    if (prevYaw!==null && delta>0 && delta<.55 && t!==previous) {
      const yawRate=Math.abs(Math.atan2(Math.sin(yaw-prevYaw),Math.cos(yaw-prevYaw)))/delta
      if (yawRate>1.6 && t-lastRustle>.34 && !swim) {
        lastRustle=t
        shot('cloth'+(1+cast%4),0,
          (.05+.09*clamp((yawRate-1.6)/4))*nearEar,
          yaw>prevYaw?-.3:.3,1.05+.12*clamp(yawRate/6))
      }
    }
    prevYaw=yaw
    // Heartbeat at low health (health hook): a soft double thump
    // at the ear, quicker and louder as health falls. Reuses the
    // landing body clip pitched far down -- no new samples.
    const heart=heartbeat(health)
    if (heart && t>=nextBeat && t!==previous) {
      nextBeat=t+60/heart.bpm
      shot('land2',0,heart.gain*nearEar,0,.42)
      shot('land2',.17,heart.gain*.62*nearEar,0,.38)
    }
    // Riding the subway (expansion/train-feel.js): tunnel air pushed
    // past the car, tied to the train's speed through `train` (0 at
    // a dwell, 1 at line speed). The rider is pinned to the car, so
    // the body's own wind above stays silent -- mode is ground and
    // speedInAir is 0 -- and this is the only speed cue aboard. A
    // broad wind bed under a stereo rush hiss, both pitched up with
    // pace; levels sit well under the swing's rush, since the car
    // walls are between the ear and the tunnel. Submitted only
    // while it can be heard, at a level already near silence when
    // it stops, so the voice ending is not a cut.
    const aboard=clamp(train)
    if (aboard>.002) {
      const hiss=.17*Math.pow(aboard,1.5)*nearEar
      pan('trainRushL','rush',t+1.31,hiss,-.62,.68+.42*aboard,true)
      pan('trainRushR','rush',t+4.87,hiss*.94,.6,.72+.44*aboard,true)
      pan('trainWind','wind',t*.9+2.13,
        .13*aboard*aboard*(1+.25*clamp(fp)),-.15,.82+.38*aboard,true)
    }
    const target = clamp(fast*1.42+.15*tug)
    lift += (target-lift)*(1-Math.exp(-Math.max(0,delta)/(target>lift?.58:2.74)))
    previous = t
    // Edited takes can run one continuous score across changes in world time.
    const clock = scoreTime ?? t
    // The score makes way for the quartet: theirs is another tune at another tempo.
    const room = roseRoom(clock,x,y,z,place)
    pan('lift','lift',clock,.52*lift,0,1,true)
    // A run at its peak brings the drums in on the bar the score is
    // playing, and they leave with it.
    drums += (clamp(peak)-drums)*(1-Math.exp(-Math.max(0,delta)/(peak>drums?.35:.9)))
    if (drums>.004) pan('drive','drive',clock,.48*drums,0,1,true)
    const music = .62*(1-.22*rumble-.35*submerged)*(1-.9*room)
    submit('music','music',cycle(clock,song),1,true,music,music)
  }
}

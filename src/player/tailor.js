import {
  V, PI, TAU, sin, cos, abs, max, min, mix, smooth, sat, signed, ribbon,
  CLOTH, rng, JACKET, HOOD, PRINT, RIB, METAL, INK,
} from './atelier.js'
import { dusk, COAT, TRIM, UNDER } from './wardrobe.js'

const blue = dusk.jacket, river = 0x2a2c53, ink = 0x0c0b1a
const red = dusk.lining, brick = 0x9f1a26, cream = 0xffe6ba, pool = 0x3cded3
const both = [-1, 1]
const tone = (c, f) => (min(255, (c>>16)*f)<<16) | (min(255, (c>>8&255)*f)<<8) | min(255, (c&255)*f)
const pin = (d,w) => max(0,1-abs(d/w))**2
const peak = (d,w) => smooth(w,0,abs(d))
const taper = v => sin(PI*(.003+.994*v))
const steps = (a,b,n) => Array.from({length:n+1}, (_,i) => mix(a,b,i/n))

// A stack of cross sections, with extra rings near the bunched elastic.
function loft(pattern, height) {
  const j = height>=pattern.at(-1)[0] ? pattern.length-1 : max(1,pattern.findIndex(r => r[0]>=height))
  const a = pattern[j-1], b = pattern[j]
  const t = sat((height-a[0])/(b[0]-a[0]))
  return a.slice(1).map((x,k) => mix(x,b[k+1],t))
}

function bodySkin({x,y}) {
  const side = x<0 ? '_r' : '_l'
  if (y<1220) {
    const t=smooth(952,1220,y)
    return ['hip',1-t,'upperleg_l',0,'upperleg_r',0,'spine_02',t]
  }
  const high=smooth(1220,1340,y)
  const shrug=smooth(1227,1402,y)*smooth(65,198,abs(x))
  return ['spine_02',1-high,'spine_03',high*(1-.6*shrug),'shoulder'+side,high*.6*shrug]
}

// A raised thigh pushes up the elastic. At each side of the jacket,
// project the fabric onto the direction of the leg in pelvis space.
// The front gathers under the pockets on a deep landing, while the
// loose back can stay extended behind the body.
export const drape = /* glsl */`
  if((kind==JACKET||kind==PRINT||kind==INK) && brush.z<-.5){
    mat3 frame=transpose(mat3(boneMatX));
    vec3 thighL=-frame*boneMatY[1].xyz;
    vec3 thighR=-frame*boneMatZ[1].xyz;
    vec2 L=vec2(length(thighL.xz),1.+thighL.y);
    vec2 R=vec2(length(thighR.xz),1.+thighR.y);
    vec2 offL=rest.xz-vec2(58.,0.), offR=rest.xz+vec2(58.,0.);
    L*=smoothstep(-.41,.61,dot(thighL.xz,offL)/max(30.,L.x*length(offL)));
    R*=smoothstep(-.41,.61,dot(thighR.xz,offR)/max(30.,R.x*length(offR)));
    vec2 press=max(L,R);
    float rise=min(.227,dot(press,vec2(.109,.122)));
    vec2 flare=normalize(rest.xz)*max(.018*press.y,.117*press.x-.102*press.y);
    transformed+=mat3(skinMatrix)*vec3(flare.x,rise,flare.y)*brush.w;
  } else if(kind==HOOD && brush.w>0.) {
    // Let the side of the hood collapse against the neck when the
    // shoulder is high, preserving the red edge behind the raised arm.
    mat3 frame=mat3(boneMatX);
    vec3 arm=mat3(boneMatY)*vec3(brush.z,-1.,0.)*.7071;
    float high=smoothstep(.03,.85,dot(frame[1],arm));
    transformed+=frame*vec3(-.048*brush.z,-.011,-.061)*(brush.w*high);
  }
`

// Costume rig locator. The loose strand and the turned silver eye share
// this point and the same wrist blend even in a fully extended pose.
function wristFrame({joint},side) {
  const suffix=side>0?'_l':'_r'
  const wrist='hand'+suffix, fore='lowerarm'+suffix
  const origin=joint(wrist)
  const down=origin.clone().sub(joint(fore)).normalize()
  const out=V(side,1,0).normalize()
  const thumb=down.clone().cross(out).multiplyScalar(side).normalize()
  const palm=thumb.multiplyScalar(sin(.46)).addScaledVector(out,-cos(.46))
  const lateral=down.clone().cross(palm).multiplyScalar(side).normalize()
  const w=ribbon(fore,wrist,.25)
  const at=(x,y,z)=>origin.clone().addScaledVector(lateral,x).addScaledVector(down,y).addScaledVector(palm,z)
  return {at,w}
}

export function spool(table,side) {
  const {at,w}=wristFrame(table,side)
  return {p:at(0,25,53),w}
}

// A pocket loom in each cuff. A strand peels off the wound silver
// thread and runs through the cream ceramic eye at the palm.
function bobbin(table,side) {
  const {at,w}=wristFrame(table,side)
  const {panel,put,cord}=table
  const ochre=0xf39836, violet=0x31264c, silver=0xb5c5dc
  function lathe(profile,point,reverse) {
    for(let j=1;j<profile.length;j++){
      const [r,z,c,g=CLOTH]=profile[j]
      const [r0,z0]=profile[j-1]
      panel(20,1,(u,v)=>put(point(TAU*u,mix(r0,r,v),mix(z0,z,v)),w,c,g,[u,v]),
        {closed:true,reverse})
    }
  }
  const drum=(a,r,z)=>at(r*cos(a),r*sin(a)-9,z)
  lathe([
    [19,32], [23,41,ink,INK], [23,46,0x292449,METAL],
    [22,49,0x211632], [20,51,ochre,METAL], [19,51,cream],
    [18,49,ink,INK], [15,48,violet], [15,51,pool],
    [14,52,0x26758c,METAL], [9,52,0x9497c5,METAL],
    [8,53,ink,INK], [8,55,ochre,METAL], [6,56,cream],
    [4,56,violet], [.05,55,ink,INK]
  ],drum,side<0)
  const thread=steps(.39,4.14,63).map(v=>drum(TAU*v,8+1.46*v,52))
  cord([...thread,at(5,10,52),at(0,15,53)],.73,w,silver,METAL,{n:5})
  const eye=(a,r,y)=>at(r*cos(a),y,53+r*sin(a))
  lathe([
    [7.6,10],[8.5,15,ink,INK],[8.5,19,ochre,METAL],
    [8.5,20,violet],[7.8,24,pool],[7,25,cream],
    [4,25,0xffefc9,METAL],[3,24,0x706181],[.05,23,ink,INK]
  ],eye,side>0)
  // Dyed tabs continue round to the visible outside of the wrist.
  for(const s of both) {
    const strip=(a,b,z,c)=>panel(9,1,(u,v)=>{
      const phi=(.43+.96*u)*s
      return put(at(z*sin(phi),mix(a,b,v),z*cos(phi)),w,c,JACKET)
    })
    strip(-22,3,44.5,ink)
    strip(-18,-1,45.2,violet)
    strip(-13,-8,45.6,ochre)
    strip(-6,-4,45.6,pool)
  }
}

// Each pattern returns a position, skeleton weights, drape and pigment.
// Edge tape and seam strokes can reuse the same surface and weights.
export function tailor(table) {
  const {put,panel,joint,wear} = table
  // The part each piece is cut as (wardrobe.js): COAT is only the shell
  // a suit is slimmed from -- torso, sleeves, collar. Everything that
  // makes it a jacket is TRIM and the knit beneath is UNDER; a suit
  // removes both, a jacket recolours them as coat.
  wear(COAT)
  const lay = ({p,w,b,c,uv},kind,colour) => put(p,w,colour??c,kind,uv,b)

  // Parametric ribbons, including narrow tapered brush marks. Width goes
  // across a pattern in [-1,1], length down a seam in [0,1].
  const braid = (n, sample, colour, kind=JACKET, width=1) =>
    panel(width,n,(u,v)=>lay(sample(2*u-1,v),kind,colour))

  // Ribbon points on a folded sleeve sit on its actual triangles. This
  // matters at the crook of the elbow, where a line cut in pattern space
  // would bury itself in a sharp fold.
  function trace(surface, rings, segments, from) {
    return (a,h,out=0) => {
      const x=(a-from)*segments/TAU, i=Math.floor(x), s=x-i
      const j = h>=rings.at(-1) ? rings.length-1 : max(1,rings.findIndex(y=>y>=h))
      const t = sat((h-rings[j-1])/(rings[j]-rings[j-1]))
      const l = from+i*TAU/segments, r = l+TAU/segments
      const p = surface(a,h,out)
      const A = surface(l,rings[j],out).p
      const B = surface(r,rings[j-1],out).p
      if(s+t<=1) p.p.copy(surface(l,rings[j-1],out).p).multiplyScalar(1-s-t)
                     .addScaledVector(A,t).addScaledVector(B,s)
      else p.p.copy(surface(r,rings[j],out).p).multiplyScalar(s+t-1)
              .addScaledVector(A,1-s).addScaledVector(B,1-t)
      return p
    }
  }

  // Length, half-width, front depth, back depth, light.
  const torso = [
    [873,174,114,95,.38], [876,202,145,132,.55], [880,206,150,135,.76],
    [901,203,149,134,.89], [907,204,150,135,.54], [914,211,156,144,.7],
    [922,219,161,149,1.04], [940,218,161,150,1], [995,209,142,147,1],
    [1100,187,123,135,.94], [1170,186,132,131,1], [1240,193,149,127,1],
    [1284,198,155,124,1.04], [1350,203,140,112,1.06],
    [1397,196,121,102,1.09], [1425,170,104,92,1.02], [1455,105,79,67,.69],
    [1466,68,66,62,.47], [1472,39,45,40,.4]
  ]
  const body = (a,h,out=0,side=a<0?-1:1) => {
    const [r,f,d,light] = loft(torso,h)
    const s = sin(a), t = cos(a)
    const X = signed(s,.91), Z = signed(t,.79-.16*smooth(1050,940,h)*smooth(-.1,.8,t))
    const gather = smooth(908,944,h)*smooth(1145,940,h)
    const pleat = sin(13*a + .024*h) + .7*sin(21*a-.012*h) + .8*cos(9*a-.003*h)
    const y = h + (9*sin(3*a-.8)+4*sin(7*a-.8)-8*Z)*smooth(1190,900,h)
             + 9*Z*smooth(1280,1440,h) - 8*X*smooth(1380,1450,h)
    // Pulls from the pockets and armholes. The centre back hangs loosely.
    const back = smooth(.13,-.86,t)
    const wing = peak(abs(a)-2.01,.93)
    const zFold = wing*(17*pin(h-1286-108*(t+.2)+23*side,60)
                         -10*pin(h-1241-92*t+28*side,52)
                         +14*pin(h-1140-113*t-26*side,91))
    const front = smooth(0,.72,t)*smooth(0,.64,abs(a))
    const tuck = front*(10*pin(h-1240-118*(abs(a)-.5)-14*side,63)
                         -12*pin(h-1130-109*(abs(a)-.5)-23*side,85)
                         +13*pin(h-1055+64*s+86*(t-.9),55))
    const flare = (5*cos(4*a+.004*h) + 4*sin(7*a-.013*h))*smooth(894,1010,h)*smooth(1450,1320,h)
    const fold = flare + zFold + tuck + gather*(8*pleat+6)
    const seam = smooth(1275,1424,h)*smooth(.6,1,t)*31
    const p = V((r+fold+out)*X+seam*side, y-smooth(1350,1460,h)*18, ((Z>0?f:d)+fold+out)*Z)
    const u = abs(a)>PI/2 ? .5-p.x/356 : .5-side*(r/356+(.5*PI-abs(a))*.54)
    const b = [smooth(1150,920,h)*smooth(875,935,h)*back*15, a+2]
    if(p.y<1220) b.push(-1,sat((1220-p.y)/352))
    const shadow = 1 - .46*back*peak(a>0?PI-a:PI+a,1.2)*smooth(1230,1370,h)
                     - .29*smooth(.74,1,abs(X))*smooth(1000,1290,h)
    const c = tone(h<908?0x19172f:blue,light*shadow*(1+.011*fold))
    return {p,w:bodySkin(p),c,b,uv:[u,(1318-y)/352]}
  }
  const heights = [...torso.slice(0,8).map(p=>p[0]), ...steps(950,1380,41),1397,1412,1425,1441,1455,1466,1472]
  panel(72, heights.length-1, (u,v,i,j)=>lay(body(TAU*(u<=.5?u:u-1), heights[j],0,u<=.5?1:-1),PRINT))

  wear(TRIM)
  // Folded zipper tape with a raised grosgrain storm flap. The two sides
  // separate above the slider to make room for the red drawstrings.
  const front = trace(body,heights,72,0)
  for(const side of both) {
    const track = (u,v,lift) => {
      const h = mix(897,1357,v)
      const q = body(0,h,lift,side)
      q.p.x += side*u
      return q
    }
    braid(62,(u,v)=>track(9+u*9,v,2.3),ink,INK)
    braid(62,(u,v)=>track(10+u*5,v,4.7-1.9*u*u),river,JACKET,2)
    braid(52,(u,v)=>track(2.6+2.8*u,v,4.1),0x777498,JACKET)
    for(let k=0;k<71;k++) {
      const start = (k+.35+(side>0?.48:0))/72
      braid(1,(u,v)=>track(2.6+2.3*u,start+.006*v+.0008*u,4.95),0x30293e,INK)
    }
    // Yoke, pocket welts and bartacks.
    const yoke = (u,v,out) => front(side*(.08+v*.89),1246+58*v+21*v*v+u,out)
    braid(16,(u,v)=>yoke(3*u,v,1.9),ink,INK)
    braid(16,(u,v)=>yoke(3+8*u,v,2.8),river)
    braid(16,(u,v)=>yoke(10+1.6*u,v,3.8),0x59577f)
    const welt = (u,v,out) => front(side*(.441+.32*v+.054*u),1115-134*v+6*u,out)
    braid(22,(u,v)=>welt(1.33*u,v,2.7),ink,INK,3)
    braid(22,(u,v)=>welt(.31+.87*u,v,7.8-3*u*u),0x303051,JACKET,3)
    braid(22,(u,v)=>welt(-.51+.065*u,v,5.9),0x5e5c7f)
    for(const start of [.014,.956]) {
      braid(2,(u,v)=>welt(.31+.85*u,start+.033*v,8.4-3*u*u),0x14132d,JACKET,3)
    }
    braid(3,(u,v)=>welt(-.75+.21*u,.049+.153*v,8.9),pool)
    braid(2,(u,v)=>welt(-.75+.14*u,.218+.023*v,8.9),cream)
    // A second, much thinner run of broken topstitching.
    for(let j=0;j<13;j++)
      braid(1,(u,v)=>welt(.97+.045*u,.04+(j+v*.61)*.071,6.9),0x777595)
  }
  // Dry brush creases rise from each pocket towards the side seam.
  // The narrow counterstroke sits just up the lit side of the larger one.
  for(const side of both) {
    const fold = (u,v,z) => {
      const a = .52+.57*v
      const h = 1130+109*(a-.5)+23*side-4*sin(PI*v)
      return front(a*side,h+u*taper(v),z)
    }
    braid(12,(u,v)=>fold(u*2.7,v,1.8),ink,INK)
    braid(10,(u,v)=>fold(u*.87-6,.13+.57*v,2.2),0x343657)
    const edge = (u,v,z) => front((2.29-.26*v-.046*sin(v*PI)+.013*u)*side,
      1354-390*v,z)
    braid(44,(u,v)=>edge(u,v,1.8),ink,JACKET)
    braid(42,(u,v)=>edge(1.6+.42*u,v,1.8),0x454063)
    braid(15,(u,v)=>front(side*(2.3+.227*v+.019*u*taper(v)),949+69*v,2.1),0x101029,JACKET)
    braid(10,(u,v)=>front(side*(2.339+.124*v-.004*u*taper(v)),950+35*v,2.1),0x54527d)
    const hem = (u,v,h)=>front(v*PI*side,h+.93*u,1.6)
    braid(36,(u,v)=>hem(u,v,887),0x12132b,JACKET)
    braid(36,(u,v)=>hem(u,v,892),0x292845)
  }
  // A little embroidered flight mark over the left pocket.
  const dart = (x,y,dx,dy,bend,w,c) => braid(9,(u,v)=>front(
    (x+dx*v)/204,y+dy*v+bend*v*(1-v)+u*w*max(.015,1-v*v),2.9),c)
  dart(78,1202,55,29,-36,4.4,cream)
  dart(76,1202,-15,20,8,4.4,cream)
  dart(96,1196,38,21,-17,2.8,pool)
  const slider = body(0,1277,9)
  const pull = slider.p
  table.ellipsoid(pull,[10,12,4],slider.w,0xbfc0c9,METAL,{n:10,m:6})
  const toggle = (u,v,lift) => {
    const p = V(5*v+6*u, -35*v, lift+6*v+3*sin(PI*v)).add(pull)
    return {p,w:slider.w}
  }
  braid(5,(u,v)=>toggle(u,v,4),0x101128)
  braid(5,(u,v)=>toggle(.78*u,.14+v*.85,5),0xf34826)
  braid(2,(u,v)=>toggle(.68*u,.68+v*.13,5.6),cream)

  wear(UNDER)
  // The knit beneath the jacket remains tucked in when the elastic
  // rides up on the leading hip.
  const lining = [
    [909,86,45],[925,138,74],[936,152,84],[946,157,93],
    [956,159,96],[966,161,98],[976,161,98],[994,155,97],[1042,146,89],
    [1102,142,94],[1180,145,102],[1267,151,102],[1329,147,89],[1365,109,78],
  ]
  panel(32,lining.length-1,(u,v,i,j)=>{
    const [h,w,d] = lining[j]
    const a=u*TAU
    const p=V(signed(sin(a),.9)*w,h+3*sin(4*a),signed(cos(a),.89)*d)
    return put(p,bodySkin(p),j===5?0x623145:ink,RIB,[u,v])
  },{closed:true})

  wear(COAT)
  // Mock neck and folded band beneath the zipper.
  const collar = [
    [1230,120,112],[1300,114,143],[1380,100,127],[1432,81,100],
    [1459,77,78],[1472,74,70],[1483,68,67],[1494,62,65],[1499,58,63],[1501,43,47]
  ]
  panel(32,collar.length-1,(u,v,i,j)=>{
    const [h,w,d] = collar[j]
    const a=u*TAU
    const p=V(sin(a)*w,h-13*max(0,cos(a)),d*cos(a)*(1-.42*smooth(1480,1280,h)*smooth(0,-1,cos(a)))-1)
    return put(p,ribbon('spine_03','neck',.75*smooth(1420,1494,h)),j>6?0x20152b:ink,RIB,[u,v])
  },{closed:true})

  // Set-in, dropped shoulders. Turn the cross section once at the elbow
  // while preserving the outside seam all the way down to the wrist.
  const sleevePattern = [
    [-92,2,2,.5],[-85,31,44,.73],[-49,66,87,.94],[-6,79,99,1.07],
    [38,81,106,1.13],[80,78,100,1.05],[135,80,92,1],[177,77,87,.96],
    [211,75,85,.88],[246,76,82,.88],[275,74,79,1],[299,72,79,1.02],
    [350,72,74,1],[390,67,69,1],[421,64,64,1],[445,62,63,.96],
    [468,60,61,1.03],[481,56,55,.91],[488,45,47,.55],[493,43,45,.87],
    [525,42,43,.88],[539,42,44,.96],[542,39,40,.65],[545,22,20,.3]
  ]
  const stations = [-92,-85,-70,-49,-30,-6,...steps(6,480,48),488,493,501,518,525,539,542,545]
  for (const side of both) {
    wear(TRIM)
    bobbin(table,side)
    const suffix = side>0?'_l':'_r'
    const arm = 'upperarm'+suffix, fore = 'lowerarm'+suffix, wrist = 'hand'+suffix
    const deltoid = joint(arm), elbow = joint(fore), hand = joint(wrist)
    const d1 = elbow.clone().sub(deltoid).normalize(), d2 = hand.clone().sub(elbow).normalize()
    const outside = V(.7071*side,.7071,0)
    const l = deltoid.distanceTo(elbow), length = l+elbow.distanceTo(hand)
    const sleeve = (a,h,out=0) => {
      const [r,f,light] = loft(sleevePattern,h)
      const twist = smooth(151,313,h)
      const travel = d1.clone().lerp(d2,twist).normalize()
      const ahead = travel.clone().cross(outside).multiplyScalar(side).normalize()
      const R = cos(a), F = sin(a)
      const u = signed(R,.91), v = signed(F,.94)
      const warp = h + 5*F*side + (8*cos(3*a+.01*h)-4*side)*smooth(315,433,h)*smooth(493,478,h)
      const off = (warp-242)*(warp>242?(length-l)/285:l/242)
      const p = elbow.clone().addScaledVector(warp>242?d2:d1,off)
      const outer = smooth(-.4,.6,R)
      const press = (mid,slope,width) => pin(h-mid-slope*F-12*R-8*side, width)
      const crook = smooth(103,184,h)*smooth(391,270,h)
      const fold = (12*press(160,46,53) - 10*press(198,42,50) + 11*press(224,39,42)
                   -12*press(243,20,35) + 13*press(275,-42,44) -9*press(301,-35,46)
                   +12*press(330,-47,66)) * (.48+.58*outer+.26*F)
                 + (9*cos(a*6+.026*h)+5*sin(a*9-.043*h)-1)*smooth(351,440,h)*smooth(489,479,h)
                 + (6*sin(3*a+.021*h+side) + 4*sin(6*a-.014*h))*smooth(14,175,h)*smooth(489,468,h)
                 - 8*crook*max(0,F) + 6*press(410,54,66)
      p.addScaledVector(outside,(r+fold+out)*u).addScaledVector(ahead,(f+fold+out)*v)
      p.y -= 9*smooth(153,112,abs(p.x))*smooth(1390,1473,p.y)
      const cap = .93+.07*smooth(-84,25,h)
      const bend = smooth(190,296,h+14*F)
      const w = h<170 ? ['spine_03',.44*(1-cap),'shoulder'+suffix,.56*(1-cap),arm,cap]
            : h<390 ? ribbon(arm,fore,bend) : ribbon(fore,wrist,.38*smooth(470,546,h))
      const c = tone(h>488?0x15152d:blue, light*(1+.014*fold)*(.65+.35*smooth(-1,.21,R)))
      return {p,w,c,uv:[a/TAU,h/540]}
    }
    wear(COAT)
    panel(40,stations.length-1,(u,v,i,j)=>lay(sleeve(TAU*u-PI,stations[j]),JACKET),{closed:true,reverse:side<0})
    wear(TRIM)
    const cut = trace(sleeve,stations,40,-PI)
    // Two sail-shaped darts point back to the shoulder. Offset piping
    // continues down the outside seam and disappears in the folds.
    const dart = (mm,v,z) => {
      const h = 30 + v*177
      const a = -1.19 + v*1.61 - .4*sin(v*PI)
      return cut(a+mm*.011,h,z)
    }
    braid(27,(u,v)=>dart((1.003-v)*(u*18-4),v,1.8),ink,INK,3)
    braid(27,(u,v)=>dart((1.003-v)*(u*14-4),v,2.8),cream,JACKET,3)
    braid(26,(u,v)=>dart(17+(1.003-v)*(u*8+8),.055+.8*v,3),pool,JACKET,2)
    const seam = (u,v,z) => cut(-1.32-.16*sin(PI*v)+.018*u,51+v*427,z)
    braid(49,(u,v)=>seam(1.4*u,v,1.6),ink,INK)
    braid(49,(u,v)=>seam(1.75+.63*u,v,2),0x4b4670)
    braid(15,(u,v)=>seam(2.75+u,v*.28,2.4),0x9995aa)
    // Elbow creases. Follow the same grain and tension as the ridges
    // above. A longer blue glint breaks into two short parallel nicks.
    const pinch = (a0,a1,mid,slope,skew,thick,colour,lift) => {
      const n = max(5,Math.ceil(10*abs(a1-a0)))
      braid(n,(u,v)=>{
        const a=mix(a0,a1,v)
        const h=mid+slope*sin(a)+12*cos(a)+8*side+skew*taper(v)
        return cut(a,h+u*thick*taper(v),lift)
      },colour,colour===ink?INK:JACKET)
    }
    pinch(-1.11,.22,197,42,1.5,3.7,ink,2.5)
    pinch(-.74,-.06,205,42,2,1.35,0x63639a,2.8)
    pinch(-.16,1.52,243,20,1,5.8,ink,2.2)
    pinch(.03,.81,231,20,6,1.7,0x41436c,2.1)
    pinch(.36,1.32,254,19,-4,1.8,river,2.1)
    pinch(-2.32,-.52,242,19,-6,4.5,ink,2.1)
    pinch(-1.93,-.91,225,17,.5,1.74,0x454672,2.1)
    pinch(-1.98,-1.6,231,17,.5,.9,0x6f6e9b,2.1)
    pinch(-.33,.51,300,-32,-2,2.9,ink,1.8)
    pinch(.63,1.81,304,-37,1,4.3,ink,1.8)
    pinch(-2,-1.32,306,-31,-2,2.9,ink,1.7)
    pinch(-2.44,-1.5,416,51,-4,2.1,0x50527a,1.9)
    pinch(.53,1.63,405,49,0,1.75,0x4a4774,1.9)

    // Dried paint rubbed into the outer cuff. Little specks catch in
    // the gathers above it, with more on the working hand.
    const drip = (a,h,r,length,c) => braid(5,(u,v)=>cut(
      a+(u*max(.06,Math.sqrt(taper(v)))*r+v*r*.45)*.015, h+length*v,2),c)
    const fleck=rng(side+307)
    for(let i=0;i<(side>0?13:24);i++){
      const a = (side>0?.57:-.58)+.92*(fleck()-.5)
      const h = 471-98*fleck()**2
      const r = .51+2.58*fleck()**3
      drip(a,h,r,r*(1.5+fleck()*2),i%5===0?red:i%3===0?cream:pool)
    }
    if(side<0){
      drip(-.79,440,3.3,18.5,pool)
      drip(-.82,459,1.45,6.7,pool)
      drip(.84,437,2.1,8.2,cream)
    }
    const piping=(u,v,h)=>cut(v*TAU-PI,h+1.3*u,1.2)
    braid(38,(u,v)=>piping(u,v,491),ink,INK)
    braid(38,(u,v)=>piping(u,v,534),0x393453)
    // Adjustable cuff tab wraps from the palm side onto the wrist.
    const tab = (u,v,z)=>cut(-.87+v*1.96,511+12*u*(1-.46*smooth(.89,1,v)),z)
    braid(16,(u,v)=>tab(1.17*u,v,2.7),ink,INK)
    braid(16,(u,v)=>tab(u,.01+.97*v,4.3),0x313157)
    braid(5,(u,v)=>tab(.72*u,.71+.16*v,5.6),pool)
    braid(2,(u,v)=>tab(.76*u,.638+.045*v,5.6),cream)
  }

  // Cross sections of the folded hood. Read each row from the throat,
  // across one shoulder and down to the point trailing over the shoulder blades.
  const hoodCuts = [
    [0x49172c, [1,1384,95],[44,1395,77],[74,1410,29],[88,1404,-38],[75,1380,-78],[44,1360,-91],[0,1350,-96]],
    [0x83192a, [3,1375,132],[60,1374,124],[129,1405,69],[142,1398,-51],[116,1358,-116],[57,1307,-141],[0,1278,-150]],
    [0xc92224, [6,1387,147],[69,1386,136],[135,1423,78],[155,1417,-65],[123,1360,-133],[58,1303,-161],[0,1274,-169]],
    [red, [15,1403,143],[65,1402,133],[132,1442,78],[146,1443,-65],[130,1380,-157],[69,1321,-174],[0,1278,-182]],
    [0xb01a27, [16,1415,142],[59,1420,121],[114,1443,69],[123,1446,-62],[116,1397,-145],[72,1345,-172],[0,1292,-182]],
    [0xef3226, [21,1422,139],[68,1437,116],[120,1468,59],[142,1471,-74],[127,1447,-154],[81,1393,-203],[0,1337,-212]],
    [0xf4472a, [34,1441,132],[79,1464,115],[122,1499,54],[143,1509,-73],[139,1480,-144],[99,1432,-187],[0,1393,-213]],
    [0xff5932, [40,1445,124],[82,1469,105],[122,1507,51],[142,1516,-67],[132,1491,-142],[97,1448,-183],[0,1415,-211]],
    [0xc52825, [44,1444,117],[78,1466,99],[111,1503,45],[130,1512,-68],[121,1486,-133],[92,1446,-169],[0,1411,-202]],
    [0x671429, [41,1428,108],[64,1451,91],[91,1480,48],[105,1471,-53],[103,1410,-110],[59,1377,-152],[0,1345,-184]],
    [0x340b20, [35,1429,112],[59,1454,88],[84,1468,44],[99,1456,-48],[89,1412,-95],[55,1356,-136],[0,1321,-158]],
    [0x240918, [32,1426,110],[57,1441,85],[82,1467,39],[92,1456,-35],[81,1427,-81],[45,1362,-123],[0,1337,-131]],
    [0x551124, [39,1430,103],[51,1448,91],[91,1468,34],[89,1462,-41],[71,1435,-88],[46,1407,-121],[0,1372,-126]],
    [0x3b0a1c, [32,1455,96],[47,1464,76],[76,1473,22],[73,1468,-32],[59,1450,-70],[35,1436,-96],[0,1417,-112]],
    [0x400d1b, [29,1445,85],[40,1465,71],[68,1476,23],[70,1470,-30],[56,1461,-54],[35,1456,-72],[0,1445,-87]],
    [0x2c102b, [0,1433,46],[23,1450,42],[46,1469,12],[49,1463,-21],[42,1461,-44],[23,1456,-54],[0,1451,-54]],
  ]
  const hood = (u,h,out=0,side=u<0?-1:1) => {
    const a = abs(u)*6
    const j = min(5,Math.floor(a)), t = a-j
    const at = row => {
      const ref = hoodCuts[row]
      const p = V(...ref[j+1]).lerp(V(...ref[j+2]),t)
      const behind = V(...ref[j||1]), ahead = V(...ref[min(7,j+3)])
      p.addScaledVector(V(...ref[j+1]).sub(behind),.29*t*(1-t)**2)
      p.addScaledVector(V(...ref[j+2]).sub(ahead),.29*t*t*(1-t))
      return p
    }
    const row = min(14,Math.floor(h))
    const p = at(row).lerp(at(row+1),h-row)
    const lift = smooth(0,2,h)*smooth(15,9,h)
    const free = smooth(0,3,h)*smooth(10,6,h)*smooth(.41,1,abs(u))
    const folds = sin(4*PI*u + .62*h) - .68*cos(7*PI*u - .37*h)
    p.x = p.x*side + lift*(6*sin(2*PI*u - .42*h)+5) + free*7
    p.y += lift*(6*folds + 3*sin(PI*u)) + (1-free)*smooth(0,2,h)*smooth(13,8,h)*22*(1-smooth(8,10,h)*smooth(.5,.86,abs(u)))
    p.z += lift*(4*folds + 3*cos(3*PI*u+.43*h) + 23*smooth(.45,.1,abs(u)))
    // The chin guard falls away from the neck in two curved points.
    const opening = smooth(.28,0,abs(u))
    p.y -= opening*(52-6*cos(h))
    p.x += side*opening*9
    const curl = sin(PI*h*.35 + PI*u)*free*10
    p.x *= 1+.078*smooth(.24,.56,abs(u))*smooth(2,6,h)*smooth(13,8,h)
    const inner = smooth(8,10,h)*smooth(14,12,h)*smooth(.45,.79,abs(u))
    p.y += (9*sin(PI*u*5.0+.65*h)+6*sin(PI*u*8.0-.46*h))*inner
    p.z += (7*sin(PI*u*8.0+.31*h)-9*pin(abs(u)-.957,.072))*inner
    p.y += 8*peak(abs(u)-.404,.19)*smooth(7,9,h)*smooth(15,12,h)
    p.z += curl
    p.x += out*sin(PI*u)
    p.z += out*cos(PI*u)
    const c = tone(hoodCuts[Math.round(h)][0],1+.05*lift*folds)
    const slide=smooth(.23,.46,abs(u))*smooth(.85,.53,abs(u))*smooth(1,5,h)*smooth(14,9,h)
    const w=['spine_03',1,side>0?'upperarm_l':'upperarm_r',0]
    return {p,w,b:[free*22,1.1*sin(PI*u),side,slide],c,uv:[u,h]}
  }
  wear(TRIM)
  // A raised rolled hem round the opening and two join lines on the
  // back. Keep all mark vertices under the same wind field as the fold.
  for(const side of both) {
    const leaf = (u,h,out) => hood(u*side,h,out,side)
    panel(30,30,(u,v)=>lay(leaf(u,v*15),HOOD),{reverse:side<0})
    braid(32,(u,v)=>leaf(v,6.55+.077*u,1.6),0xa72028,HOOD)
    braid(31,(u,v)=>leaf(v,6.73+.055*u,1.65),0xff8452,HOOD)
    braid(16,(u,v)=>leaf(1-(.011+.002*u),2.6+4.33*v,1.6),0xae1d28,HOOD)
    braid(16,(u,v)=>leaf(1-(.015+.002*u),3+3.52*v,1.8),0xff5f40,HOOD)
    // Sloping crease with a crisp brush point.
    const crease = (u,v,z) => leaf(.535+v*.409,4.52+.42*sin(v*PI)-.1*v+u*taper(v),z)
    braid(22,(u,v)=>crease(.089*u,v,1.5),brick,HOOD)
    braid(22,(u,v)=>crease(.126+.021*u,v,1.8),0xff7b56,HOOD)

    braid(18,(u,v)=>{
      const a=leaf(0,7*v,0), b=leaf(0,15-8*v,0)
      a.p.lerp(b.p,.5+.5*u)
      a.p.x -= side*7*(1-u*u)
      return a
    },0x85213a,HOOD,3)
    braid(19,(u,v)=>leaf(.009+.007*u,1.17+5.81*v,1.8),0x620f24,HOOD)
    braid(19,(u,v)=>leaf(.022+.004*u,1.47+5.5*v,2),0xff9357,HOOD)

    // Rubber drawcords, small metal grommets and contrasting dipped ends.
    const eye = leaf(.112,5.65,4).p
    const socket = (delta,r,c,group) => {
      table.ellipsoid(eye.clone().add(V(0,0,delta)),[r,r,3],'spine_03',c,group,{n:12,m:6})
    }
    socket(0,9,ink,INK)
    socket(1.9,7.2,0xc98b67,METAL)
    socket(3.3,4.6,ink,INK)
    const length = side>0 ? 176 : 141
    const rope = v => eye.clone().add(V(side*(12*sin(v*PI*1.44)+8*v),
      -v*length,5+17*smooth(0,.58,v)+6*sin(v*4.3)))
    const drift = v => [19*v**1.4,side*.81+v,length*v,v]
    const line = (a,b,n,width,colour) => {
      table.cord(steps(a,b,n).map(rope),width,'spine_03',colour,JACKET,
        {n:7,extra:(p,t)=>drift(mix(a,b,t))})
    }
    line(0,1,15,3.45,0xddb796)
    for(let i=0;i<10;i++)line(i*.081+.044,i*.081+.063,1,3.79,0x764554)
    line(.866,.973,2,4.8,ink)
    line(.934,.954,1,4.94,pool)
    line(.968,1.02,1,4.17,red)
  }
}

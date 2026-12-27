import * as T from 'three'
import {features} from './features.js'
import {drape} from './tailor.js'
import {shadowCode} from '../render/shadows.js'

// A person other than Rook brings their own painted face (features.js).
// `accent`, for a person other than Rook, recolours the turquoise of the
// back print as their own colour, keeping its light and dark.
export function layers(uniforms, portrait = features, accent = null) {
  const defines = {}
  if(uniforms.lightCount) defines.CITY_LIGHTS=1
  if(uniforms.panelCast) defines.PANELS=1
  if(uniforms.solar_low?.value) defines.SINGLE_SAMPLE=1
  return new T.ShaderMaterial({
    name:'Silk & ink', uniforms, side:T.DoubleSide, defines,
    vertexShader:vertex,
    fragmentShader:(portrait === features ? fragment : fragment.replace(features,()=>portrait)).replace(printed,()=>accent ? recolour(accent) : printed).replace('/* key shadow */',uniforms.solar_active ? shadowCode :
       'float sunlit(vec3 p,vec3 n,out float sky) {sky=1.;return 1.;}')
  })
}

const printed = 'dye=mix(dye,design.rgb,pigment);'
const recolour = hex => {
  const c = [hex>>16,hex>>8&255,hex&255].map(v=>(v/255).toFixed(3)).join(',')
  return `{vec3 own=vec3(${c})*(.3+1.15*dot(design.rgb,vec3(.3,.59,.11)));
      dye=mix(dye,mix(design.rgb,own,smoothstep(.12,.4,min(design.g,design.b)-design.r)),pigment);}`
}

// Use the same moving curls, hem, cords and hood for both passes.
export function depth(uniforms) {
  return new T.ShaderMaterial({
    name:'Rook silhouette', side:T.DoubleSide, uniforms, colorWrite:false,
    vertexShader:vertex, fragmentShader:'void main(){ gl_FragColor=vec4(1.); }'
  })
}

const common = /* glsl */`
uniform float wind, time, paint, lit, night, studio;
varying float pocket;
uniform vec3 sun, flow, curlLag, recognition;
uniform float expressiveLenses;
uniform float fpBody;
uniform vec4 motion, look;
varying vec4 swatch;
varying vec2 mark, tex, polish;
varying vec3 rest, toEye, surface;
varying float viewDepth;
const int CLOTH = 0, INK = 1, METAL = 2, RIB = 3, COIL = 4, STROKE = 5;
const int FACE = 6, HAND = 7, DENIM = 8, JACKET = 9, HOOD = 10, PRINT = 11, LEATHER = 12;
const int SUIT = 13, SUITMETAL = 14, MASK = 15, MASKRED = 16, MASKGOLD = 17,
  MASKWHITE = 18, GONE = 19, GLOVE = 20, SUITGLOSS = 21, SUITLEG = 22,
  EMBLEMDARK = 23, EMBLEMRED = 24, EMBLEMGOLD = 25, EMBLEMWHITE = 26,
  SUITLEGWEB = 27, EMBLEMBOLD = 28, BAKEDTORSO = 29, BAKEDARM = 30,
  BAKEDLEG = 31, BAKEDGLOVE = 32, BAKEDBOOT = 33, BAKEDMASK = 34,
  SHELLTORSO = 35, SHELLARM = 36, SHELLLEG = 37, SHELLGLOVE = 38,
  SHELLBOOT = 39, SHELLMASK = 40, MASKPINK = 41,
  EMBLEMPINK = 42, SUITLEGPINK = 43, EMBLEMBLACK = 44;
`

const vertex = common + /* glsl */`
attribute vec4 pigment;
attribute vec4 brush;
attribute float occlusion;
// A suit is the jacket shell fitted skin-tight to the body, as a pure
// function of the bind position (millimetres) so the torso and sleeve
// panels, which only overlap, move together and never tear apart. The
// jacket pattern is a loose garment -- half-width up to 219mm at the hem,
// sleeve cross-sections up to 81x106mm -- so the draw-in is strong and
// height-varying: hips and waist come in far more than the chest, the
// hem lifts to the hips, and each sleeve is pulled toward the arm's axis
// (extra in depth, where the sleeve is deepest) to deltoid, bicep,
// forearm and wrist radii. Measured against the person.py bodies and
// checked with scripts/suit-bake/render-figure.mjs.
vec3 suitShape(vec3 p){
  float ax=abs(p.x);
  float fx=(.70+.04*smoothstep(950.,1100.,p.y)+.06*smoothstep(1150.,1320.,p.y))
    *(.90+.10*smoothstep(900.,1020.,p.y));
  float fz=.70+.05*smoothstep(950.,1120.,p.y)+.07*smoothstep(1180.,1350.,p.y);
  vec3 torso=vec3(p.x*fx,p.y+68.*(1.-smoothstep(873.,1010.,p.y)),p.z*fz);
  // Muscle shaping: pectorals and abdominals in front, lats and the
  // folded waldo ridges behind, all as smooth bind-space bulges.
  float pec=exp(-pow((ax-88.)/74.,2.))*exp(-pow((p.y-1338.)/72.,2.));
  float absM=exp(-pow(ax/86.,2.))*exp(-pow((p.y-1145.)/118.,2.));
  float lat=exp(-pow((ax-128.)/62.,2.))*exp(-pow((p.y-1260.)/150.,2.));
  torso.z+=sign(p.z)*(15.*pec+8.*absM)*step(0.,p.z);
  torso.z-=13.*lat*step(p.z,0.);
  torso.x+=sign(p.x)*7.*lat;
  // Flatten the jacket's uneven hem into a suit's waist line.
  torso.y=mix(torso.y,945.,.75*(1.-smoothstep(900.,980.,p.y)));
  // The collar becomes a slim neck seal, not a mock-neck band.
  float neck=smoothstep(1400.,1480.,p.y)*smoothstep(150.,90.,ax);
  torso.x*=mix(1.,.80,neck);
  torso.z*=mix(1.,.82,neck);
  float side=p.x<0.?-1.:1.;
  vec3 a=vec3(side*178.,1438.,2.), b=vec3(side*538.,1008.,28.);
  vec3 ab=b-a;
  float t=clamp(dot(p-a,ab)/dot(ab,ab),0.,1.);
  vec3 axis=a+ab*t;
  float f=.62-.10*smoothstep(.05,.35,t)+.04*smoothstep(.30,.55,t)
    -.02*smoothstep(.62,.85,t)+.12*smoothstep(.82,1.,t);
  vec3 off=p-axis;
  off.z*=.72;
  vec3 arm=axis+off*f;
  return mix(torso,arm,smoothstep(200.,285.,ax));
}
vec3 legShape(vec3 p){
  // Suit legs: the denim is cut slim and was drawn in further, which
  // left sticks under the torso. A suit leg is athletic -- full thigh
  // and calf, narrower knee and ankle -- so it is let out, not in.
  float side=p.x<0.?-1.:1.;
  float cx=side*92.;
  float f=1.02+.10*exp(-pow((p.y-730.)/200.,2.))
    -.04*exp(-pow((p.y-505.)/70.,2.))
    +.09*exp(-pow((p.y-370.)/120.,2.))
    -.18*smoothstep(380.,280.,p.y)-.12*smoothstep(260.,210.,p.y);
  float fz=1.02+.05*exp(-pow((p.y-720.)/220.,2.))
    +.04*exp(-pow((p.y-370.)/120.,2.))
    -.08*smoothstep(300.,180.,p.y);
  return vec3(cx+(p.x-cx)*f,p.y,p.z*fz);
}
vec3 bootShape(vec3 p){
  // The baked suit's boot: the sneaker drawn in to a fitted shaft.
  float side=p.x<0.?-1.:1.;
  float cx=side*92.;
  return vec3(cx+(p.x-cx)*.88,p.y,p.z*.94);
}
#include <skinning_pars_vertex>
void main(){
  swatch=pigment;
  pocket=occlusion;
  rest=position*1000.;
  mark=brush.xy;
  polish=brush.zw;
  tex=uv;
  int kind=int(pigment.w+.5);
  vec3 objectNormal=normal;
  vec3 transformed=position;
  if(kind==SUIT||kind==SUITMETAL||kind==SUITGLOSS||kind==BAKEDTORSO||
     kind==BAKEDARM||(kind>=EMBLEMDARK&&kind<=EMBLEMWHITE)||kind==EMBLEMBOLD||kind==EMBLEMPINK||kind==EMBLEMBLACK){
    transformed=suitShape(rest)*.001;
    objectNormal=normalize(objectNormal*vec3(1.18,1.,1.18));
  }else if(kind==SUITLEG||kind==SUITLEGWEB||kind==SUITLEGPINK||kind==BAKEDLEG){
    transformed=legShape(rest)*.001;
    objectNormal=normalize(objectNormal*vec3(1.12,1.,1.12));
  }else if(kind==BAKEDBOOT){
    transformed=bootShape(rest)*.001;
  }
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  ${drape}
  // Jacket-only geometry under a suit: every vertex to one point inside
  // the torso, after skinning, so its triangles degenerate whatever the
  // pose. The fragment discards them too, for mixed edges.
  if(kind==GONE) transformed=vec3(0.,.92,0.);
  // The high roofs catch more of the crosswind. Build pressure along
  // the actual flight path and introduce smaller, faster folds as it rises.
  float roof=smoothstep(135.,422.,modelMatrix[3].y);
  float speed2=dot(flow,flow);
  float gust=smoothstep(361.,9900.,speed2);
  vec3 breeze=transpose(mat3(modelMatrix))*vec3(1.,.116*roof,.35)*wind*(1.-.85*studio)*
    (1.+roof*(.95+.44*sin(time*3.1)+.37*cos(time*1.7)));
  vec3 stream=flow*inversesqrt(1.+.0012*speed2)*(1.+.69*gust);
  if(kind==COIL){
    float wave=position.x*16.+position.z*11.;
    float flutter=sin(4.6*time+wave)*wind*(1.+roof)+
      (1.4*gust+.48*roof)*sin(16.7*time-wave+position.y*28.);
    vec3 loose=curlLag+vec3(.009*motion.x+.002*flutter+.006*gust*sin(21.7*time+wave),
       .005*motion.y+.003*flutter,-.009*motion.z-.002*flutter+.005*gust*cos(time*25.3+wave));
    // Let the little coil at the temple float a beat behind the wind.
    float forelock=smoothstep(52.,100.,rest.z)*recognition.x;
    loose+=mat3(skinMatrix)*vec3(-.023,.01*sin(8.1*time+wave),.013)*forelock;
    transformed+=brush.x*(loose+.008*breeze-.00079*stream);
  } else if(kind==JACKET && brush.z>0.){
    mat3 chest=mat3(skinMatrix);
    vec3 pull=transpose(chest)*(.17*breeze-vec3(0.,.95,0.)-.061*stream);
    pull.x+=motion.x*.22+wind*.072*sin(4.*time+brush.y)+
      (.46*gust+.065*roof)*sin(19.*time+3.1*brush.y-1.7*brush.w);
    // Constrain the arc to the outside of her jacket.
    pull.y=min(-.32,pull.y-.33+.18*motion.y);
    pull.z=max(.03,pull.z+.34*gust*brush.w*cos(24.*time+brush.y));
    transformed+=.001*brush.z*chest*(normalize(pull)+vec3(0.,1.,0.));
  } else if(kind==JACKET||kind==HOOD||kind==PRINT){
    vec3 drift=vec3(motion.x*.72,.68*motion.y+.22*wind*sin(time*5.+brush.y),-motion.z);
    float wave=brush.y*2.+position.y*23.;
    vec3 wake=vec3(.51*sin(19.3*time+wave),.54*cos(14.7*time-wave),.47*sin(24.4*time+wave));
    drift+=wake*(gust+.24*roof);
    transformed+=.001*brush.x*(drift+breeze*(.52+.33*sin(time*4.+brush.y))-.039*stream);
  }
  surface=mat3(modelMatrix)*objectNormal;
  vec4 p=modelMatrix*vec4(transformed,1.);
  toEye=cameraPosition-p.xyz;
  vec4 mv=viewMatrix*p;
  viewDepth=-mv.z;
  gl_Position=projectionMatrix*mv;
}
`

const fragment = common + /* glsl */`
uniform sampler2D scan, art, twill, suitFabric, suitMetal, suitLeather;
uniform sampler2D ffhMap, ffhNorm;
uniform float ffhReady;
uniform float ffhMethod;
uniform vec2 damp;
#ifdef CITY_LIGHTS
uniform int lightCount;
uniform vec4 lantern[6], flare[6];
#endif
#ifdef PANELS
uniform vec4 panelCast[3];
#endif
/* key shadow */
float sat(float a){return clamp(a,0.,1.);}
float sq(float v){return v*v;}
float ss(float a,float b,float v){
  float w=sat((v-a)/(b-a));
  return w*w*(3.-2.*w);
}
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  p3 += dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 q){
  vec2 i=floor(q), f=fract(q); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
    mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
}

` + features + /* glsl */`

// ---- Suit realism -------------------------------------------------------
// Crisp per-fragment suit design in anatomical (bind) millimetres, over
// sourced CC0 material tiles (suit-material.js: ambientCG fabric, metal
// and leather normal+roughness). Webbing, seams, stitching and spiders
// are signed-distance shapes, so they stay sharp at any zoom instead of
// dissolving into vertex paint.
float segD(vec2 p,vec2 a,vec2 b){
  vec2 pa=p-a, ba=b-a;
  float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);
  return length(pa-ba*h);
}
float spiderD(vec2 p,float scale){
  p/=scale;
  vec2 q=vec2(abs(p.x),p.y);
  float d=min((length(vec2(p.x/17.,(p.y+6.)/42.))-1.)*17.,
              (length(vec2(p.x/13.,(p.y-48.)/16.))-1.)*13.);
  d=min(d,segD(q,vec2(12.,30.),vec2(54.,60.))-5.5);
  d=min(d,segD(q,vec2(54.,60.),vec2(88.,50.))-3.2);
  d=min(d,segD(q,vec2(14.,18.),vec2(62.,34.))-5.5);
  d=min(d,segD(q,vec2(62.,34.),vec2(90.,10.))-3.2);
  d=min(d,segD(q,vec2(14.,-2.),vec2(64.,-6.))-5.5);
  d=min(d,segD(q,vec2(64.,-6.),vec2(92.,-34.))-3.2);
  d=min(d,segD(q,vec2(10.,-24.),vec2(48.,-52.))-5.);
  d=min(d,segD(q,vec2(48.,-52.),vec2(74.,-92.))-2.8);
  return d*scale;
}
// Black Symbiote spider (Nathan's reference): one solid white body,
// collarbone to waist, with four thick chevron leg pairs whose tips
// wrap round the shoulders and sides (arc ~225mm is ~70 degrees round
// the torso). Not spiderD scaled up: that spider's thin legs and
// narrow body read as a small emblem however large it is drawn.
// p is (arc, y-centre) in millimetres; the body is ~68mm wide and
// ~380mm tall, the legs ~450mm tip to tip.
float blackSpiderD(vec2 p){
  vec2 q=vec2(abs(p.x),p.y);
  float d=min((length(vec2(p.x/33.,(p.y-95.)/78.))-1.)*33.,
              (length(vec2(p.x/27.,p.y/88.))-1.)*27.);
  d=min(d,(length(vec2(p.x/20.,(p.y+100.)/88.))-1.)*20.);
  d=min(d,(length(vec2(p.x/20.,(p.y-158.)/24.))-1.)*20.);
  d=min(d,segD(q,vec2(18.,120.),vec2(98.,166.))-12.5);
  d=min(d,segD(q,vec2(98.,166.),vec2(218.,104.))-10.);
  d=min(d,segD(q,vec2(24.,84.),vec2(112.,116.))-12.5);
  d=min(d,segD(q,vec2(112.,116.),vec2(228.,34.))-10.);
  d=min(d,segD(q,vec2(24.,44.),vec2(116.,58.))-12.5);
  d=min(d,segD(q,vec2(116.,58.),vec2(216.,-36.))-10.);
  d=min(d,segD(q,vec2(20.,0.),vec2(102.,-16.))-12.);
  d=min(d,segD(q,vec2(102.,-16.),vec2(186.,-108.))-9.5);
  return d;
}
vec3 perturbN(vec3 N,vec3 V,vec2 uv,vec3 mapN,float amt){
  vec3 q0=dFdx(-V), q1=dFdy(-V);
  vec2 st0=dFdx(uv), st1=dFdy(uv);
  vec3 S=normalize(q0*st1.t-q1*st0.t);
  vec3 T=-normalize(cross(N,S));
  mat3 tbn=mat3(S,T,N);
  return normalize(tbn*normalize(mix(vec3(0.,0.,1.),mapN,amt)));
}
// Webbing: concentric arcs and radial spokes from the emblem centre on
// the torso, a diagonal lattice on arms and legs. Returns groove
// coverage; the caller shades a dark groove with a lit lip beside it.
float webLines(vec2 p,vec2 centre,float spacing){
  vec2 q=p-centre;
  float r=length(q*vec2(1.,.82));
  float rings=abs(fract(r/spacing)-.5)*spacing;
  float ang=atan(q.y,q.x);
  float spokes=abs(fract(ang/6.28318*14.)-.5)*max(r,40.)*.449;
  return min(rings,spokes);
}
float lattice(vec2 p,float spacing){
  float a=abs(fract((p.x+p.y)/spacing)-.5)*spacing*.7071;
  float b=abs(fract((p.x-p.y)/spacing)-.5)*spacing*.7071;
  return min(a,b);
}
// Detail one suit fragment: panel design, webbing, seams, emblem and
// the sourced material micro-surface. Modifies dye and N; returns
// roughness in .x and specular strength in .y via suitMat.
vec2 suitMat;
// Baked Far From Home atlas addressing, by bind-space anatomical
// coordinates. Layout must match scripts/suit-bake/ffh.py.
vec2 ffhUV(int kind){
  if(kind>=SHELLTORSO) kind-=6; // shell regions share the baked charts
  float arc=atan(rest.x,rest.z)*185.;
  if(kind==BAKEDTORSO){
    float bArc=mod(arc-290.+581.,1162.)-581.;
    return vec2((bArc+581.)/1162.,1.-(1520.-rest.y)/690.*.390625);
  }
  if(kind==BAKEDLEG){
    float side=rest.x<0.?0.:1.;
    float cx=rest.x<0.?-92.:92.;
    float ang=atan(rest.x-cx,rest.z);
    return vec2((side*256.+(ang+3.14159)/6.28318*256.)/1024.,
      1.-(400.+(980.-rest.y)/860.*400.)/1024.);
  }
  // Each chart clamps to its own rect: shell vertices can sit outside
  // the range the tailored figure spanned (clavicles inside |x| 130).
  if(kind==BAKEDARM){
    // Angle around the bind arm axis, so inner-arm detail is not
    // compressed the way a flat z chart compressed it.
    float ax=clamp(abs(rest.x),130.,650.);
    float axisY=mix(1438.,1008.,clamp((ax-190.)/348.,0.,1.));
    float ang=atan(rest.y-axisY,rest.z-14.);
    return vec2((512.+(ax-130.)/520.*512.)/1024.,
      1.-(400.+(3.14159-ang)/6.28318*400.)/1024.);
  }
  if(kind==BAKEDGLOVE)
    return vec2((512.+(clamp(abs(rest.x),430.,660.)-430.)/230.*256.)/1024.,
      1.-(800.+(1120.-clamp(rest.y,840.,1120.))/280.*224.)/1024.);
  if(kind==BAKEDBOOT)
    return vec2((clamp(rest.x,-210.,210.)+210.)/420.*.5,
      1.-(800.+(180.-clamp(rest.z,-180.,180.))/360.*224.)/1024.);
  float headArc=clamp(atan(rest.x,rest.z)*90.,-283.,283.);
  return vec2((768.+(headArc+283.)/566.*256.)/1024.,
    1.-(800.+(1760.-clamp(rest.y,1480.,1760.))/280.*224.)/1024.);
}

// Method A (FFH A Silk): sajiiid-style bind-space panel design, drawn
// per-fragment from rest millimetres on the untouched MakeHuman mesh.
// Boundaries from out/methods/a/DESIGN.md, softened over a few mm.
float pwA(float y){
  float hw=y<1000.?mix(138.,132.,ss(900.,1000.,y)):
    y<1100.?mix(132.,110.,ss(1000.,1100.,y)):
    y<1200.?mix(110.,114.,ss(1100.,1200.,y)):
    y<1300.?mix(114.,130.,ss(1200.,1300.,y)):
    y<1380.?mix(130.,148.,ss(1300.,1380.,y)):
    y<1450.?mix(148.,162.,ss(1380.,1450.,y)):
    mix(162.,118.,ss(1450.,1550.,y));
  return hw;
}
float pwB(float y){
  return y<1050.?mix(134.,124.,ss(900.,1050.,y)):
    y<1200.?mix(124.,128.,ss(1050.,1200.,y)):
    y<1350.?mix(128.,142.,ss(1200.,1350.,y)):
    y<1450.?mix(142.,160.,ss(1350.,1450.,y)):
    mix(160.,118.,ss(1450.,1550.,y));
}
vec3 ffhPanel(int kind){
  float ax=abs(rest.x), y=rest.y, z=rest.z;
  vec3 red=vec3(.69,.11,.13), black=vec3(.094,.098,.118),
    grey=vec3(.18,.192,.224), web=vec3(.408,.055,.078);
  vec3 c=black;
  if(kind<=SHELLGLOVE) c+=vec3(.027)*step(mod(y,7.),1.2);
  float hw=pwA(y);
  bool redPanel=false;
  if((kind==SHELLTORSO||kind==SHELLLEG)&&z>22.&&ax<hw&&
     y>932.+48.*pow(ax/140.,2.)&&y>900.) redPanel=true;
  if(kind==SHELLTORSO&&z<-22.&&ax<pwB(y)&&y>955.) redPanel=true;
  if(ax<205.&&y>1422.-.26*max(0.,ax-55.)&&y<1560.&&
     (kind==SHELLTORSO||kind==SHELLARM||kind==SHELLMASK)) redPanel=true;
  if(kind==SHELLTORSO&&z>0.&&ax>=hw&&ax<hw+58.&&y>1040.&&y<1390.) c=grey;
  float s=ax<158.?mix(-40.,0.,ss(120.,158.,ax)):
    ax<329.?mix(0.,242.,ss(158.,329.,ax)):
    ax<513.?mix(242.,528.,ss(329.,513.,ax)):
    mix(528.,640.,ss(513.,620.,ax));
  float axisY=ax<329.?mix(1389.,1218.,ss(158.,329.,ax)):
    mix(1218.,1035.,ss(329.,513.,ax));
  if(kind==SHELLARM&&s<74.&&y>axisY+14.) redPanel=true;
  if(kind==SHELLARM&&s>260.&&s<302.) redPanel=!(s>278.&&s<287.);
  if((kind==SHELLTORSO||kind==SHELLLEG)&&ax>104.&&ax<162.&&
     y>998.&&y<1032.&&z>-10.) redPanel=!(y>1006.&&y<1017.);
  if(kind==SHELLGLOVE){
    if(ax>532.||(z>205.&&ax>455.)) redPanel=true;
    if(s>488.&&s<522.) c=grey;
    if(s>502.&&s<512.) redPanel=true;
  }
  if(kind==SHELLBOOT) redPanel=true;
  if(kind==SHELLMASK) redPanel=true;
  if(redPanel) c=red;
  if(kind==SHELLBOOT&&y>262.) c=black;
  if(kind==SHELLBOOT&&y<16.) c=black*.5;
  // Webbing on red: rings + spokes, torso and mask.
  if(redPanel&&(kind==SHELLTORSO||kind==SHELLMASK)){
    vec2 centre=kind==SHELLMASK?vec2(0.,1612.):vec2(0.,1402.);
    float spacing=kind==SHELLMASK?37.:48.;
    float wd=webLines(vec2(rest.x,y),centre,spacing);
    c=mix(c,web,ss(2.6,.8,wd)*.55);
  }
  if(kind==SHELLBOOT&&y>=16.&&y<=262.){
    float line=min(mod(ax-89.,27.),mod(y,46.));
    c=mix(c,web,ss(3.,1.,line)*.55);
  }
  // Emblems: small dark chest spider, large back spider.
  if(kind==SHELLTORSO&&z>40.){
    float d=spiderD(vec2(rest.x,y-1336.)*2.2,1.);
    c=mix(c,vec3(.66,.67,.71),ss(4.,1.,d));
    c=mix(c,vec3(.063,.063,.078),ss(1.5,-1.,d));
  }
  if(kind==SHELLTORSO&&z<-40.){
    float d=spiderD(vec2(rest.x,y-1312.)*1.05,1.);
    c=mix(c,vec3(.94,.94,.96),ss(3.,0.,d));
  }
  suitMat=vec2(.52,.34);
  return c;
}

float lensD(vec2 q){ // q = (abs(rest.x)-37, rest.y-1628), mm
  // Angular teardrop polygon, convex clockwise; rim = lensD-4.5.
  float d=1e5;
  d=min(d,segD(q,vec2(-22.,-17.),vec2(-15.,7.)));
  d=min(d,segD(q,vec2(-15.,7.),vec2(-2.,22.)));
  d=min(d,segD(q,vec2(-2.,22.),vec2(22.,30.)));
  d=min(d,segD(q,vec2(22.,30.),vec2(24.,7.)));
  d=min(d,segD(q,vec2(24.,7.),vec2(15.,-19.)));
  d=min(d,segD(q,vec2(15.,-19.),vec2(-7.,-26.)));
  d=min(d,segD(q,vec2(-7.,-26.),vec2(-22.,-17.)));
  bool inside=
    (7.*(q.y+17.)-24.*(q.x+22.))<=0. &&
    (13.*(q.y-7.)-15.*(q.x+15.))<=0. &&
    (24.*(q.y-22.)-8.*(q.x+2.))<=0. &&
    (2.*(q.y-30.)+23.*(q.x-22.))<=0. &&
    (-9.*(q.y-7.)+26.*(q.x-24.))<=0. &&
    (-22.*(q.y+19.)+7.*(q.x-15.))<=0. &&
    (-15.*(q.y+26.)-9.*(q.x+7.))<=0.;
  return inside?-d:d;
}
float lensD3(vec2 q){ // q = (abs(rest.x)-36, rest.y-1632), mm
  // V3 lens: smaller slanted teardrop than lensD (36x42mm vs
  // 46x56mm), inner point low, outer point high (FFH reference).
  // Convex clockwise polygon; rim width tapers in maskPaint.
  float d=1e5;
  d=min(d,segD(q,vec2(-19.,-13.),vec2(-13.,5.)));
  d=min(d,segD(q,vec2(-13.,5.),vec2(-2.,16.)));
  d=min(d,segD(q,vec2(-2.,16.),vec2(15.,22.)));
  d=min(d,segD(q,vec2(15.,22.),vec2(19.,3.)));
  d=min(d,segD(q,vec2(19.,3.),vec2(11.,-15.)));
  d=min(d,segD(q,vec2(11.,-15.),vec2(-6.,-20.)));
  d=min(d,segD(q,vec2(-6.,-20.),vec2(-19.,-13.)));
  bool inside=
    (6.*(q.y+13.)-18.*(q.x+19.))<=0. &&
    (11.*(q.y-5.)-11.*(q.x+13.))<=0. &&
    (17.*(q.y-16.)-6.*(q.x+2.))<=0. &&
    (4.*(q.y-22.)+19.*(q.x-15.))<=0. &&
    (-8.*(q.y-3.)+18.*(q.x-19.))<=0. &&
    (-17.*(q.y+15.)+5.*(q.x-11.))<=0. &&
    (-13.*(q.y+20.)-7.*(q.x+6.))<=0.;
  return inside?-d:d;
}
float lensDsym(vec2 q){ // q = (abs(rest.x)-38, rest.y-1626), mm
  // Symbiote V3 (method 35): larger angular frameless lens,
  // 49x84mm angry leaf (v3-symbiote.py LENS_V3L, iter15).
  float d=1e5;
  d=min(d,segD(q,vec2(-25.,-10.),vec2(-17.,14.)));
  d=min(d,segD(q,vec2(-17.,14.),vec2(2.,30.)));
  d=min(d,segD(q,vec2(2.,30.),vec2(24.,38.)));
  d=min(d,segD(q,vec2(24.,38.),vec2(23.,2.)));
  d=min(d,segD(q,vec2(23.,2.),vec2(9.,-30.)));
  d=min(d,segD(q,vec2(9.,-30.),vec2(-7.,-46.)));
  d=min(d,segD(q,vec2(-7.,-46.),vec2(-21.,-29.)));
  d=min(d,segD(q,vec2(-21.,-29.),vec2(-25.,-10.)));
  bool inside=
    (8.*(q.y+10.)-24.*(q.x+25.))<=0. &&
    (19.*(q.y-14.)-16.*(q.x+17.))<=0. &&
    (22.*(q.y-30.)-8.*(q.x-2.))<=0. &&
    (-1.*(q.y-38.)+36.*(q.x-24.))<=0. &&
    (-14.*(q.y-2.)+32.*(q.x-23.))<=0. &&
    (-16.*(q.y+30.)+16.*(q.x-9.))<=0. &&
    (-14.*(q.y+46.)-17.*(q.x+7.))<=0. &&
    (-4.*(q.y+29.)-19.*(q.x+21.))<=0.;
  return inside?-d:d;
}
float lensDacross(vec2 q){ // q = (abs(rest.x)-37, rest.y-1628), mm
  // Across (Miles, methods 19/26/34): tall rounded oval, not the
  // standard angular lensD -- 43x68mm white vs 46x56, top leaning
  // out, egg-tapered narrower at the bottom. Superellipse SDF via
  // (r-1)/|grad r| so the red rim stays an even width. Mirror of
  // method-lens.py lens_sd_across; keep the two in step.
  vec2 p=mat2(cos(.22),sin(.22),-sin(.22),cos(.22))*q;
  float taper=1.-.22*ss(6.,-32.,p.y)-.06*ss(14.,34.,p.y);
  vec2 u=vec2(p.x/(21.5*taper),p.y/34.);
  float r=pow(pow(abs(u.x),2.2)+pow(abs(u.y),2.2),1./2.2);
  float g=length(vec2(pow(max(r,.01),-1.2)*pow(abs(u.x),1.2)/(21.5*taper),
    pow(max(r,.01),-1.2)*pow(abs(u.y),1.2)/34.));
  return (r-1.)/max(g,1e-4);
}
float spiderB(vec2 p,float cy,float scale,float xfac){
  // Method B spider, body enlarged / legs thinned (see method-shader.py).
  vec2 q=vec2(abs(p.x)*xfac,(p.y-cy))/scale;
  float d=min((length(vec2(q.x/26.,(q.y+2.)/44.))-1.)*26.,
              (length(vec2(q.x/15.,(q.y-48.)/16.))-1.)*15.);
  d=min(d,segD(q,vec2(16.,32.),vec2(42.,64.))-4.4);
  d=min(d,segD(q,vec2(42.,64.),vec2(70.,54.))-2.7);
  d=min(d,segD(q,vec2(19.,18.),vec2(48.,38.))-4.4);
  d=min(d,segD(q,vec2(48.,38.),vec2(72.,14.))-2.7);
  d=min(d,segD(q,vec2(19.,0.),vec2(49.,-2.))-4.4);
  d=min(d,segD(q,vec2(49.,-2.),vec2(74.,-30.))-2.7);
  d=min(d,segD(q,vec2(15.,-22.),vec2(37.,-54.))-4.1);
  d=min(d,segD(q,vec2(37.,-54.),vec2(56.,-94.))-2.6);
  return d*scale;
}
float pwE(float y){ // E torso arc boundary (method B table)
  return y<960.?mix(120.,128.,ss(830.,960.,y)):
    y<1040.?mix(128.,136.,ss(960.,1040.,y)):
    y<1120.?mix(136.,140.,ss(1040.,1120.,y)):
    y<1200.?mix(140.,150.,ss(1120.,1200.,y)):
    y<1280.?mix(150.,164.,ss(1200.,1280.,y)):
    y<1360.?mix(164.,188.,ss(1280.,1360.,y)):
    y<1440.?mix(188.,214.,ss(1360.,1440.,y)):
    mix(214.,226.,ss(1440.,1520.,y));
}
vec3 ffhPanelRefine(int kind,bool e){
  float ax=abs(rest.x), y=rest.y, z=rest.z;
  vec3 red=vec3(.698,.086,.118), redDk=vec3(.431,.047,.071),
    black=vec3(.102,.106,.129), grey=vec3(.204,.216,.251),
    pale=vec3(.894,.588,.557), silver=vec3(.659,.675,.706);
  vec3 c=black;
  if(kind<=SHELLGLOVE) c+=vec3(.027)*step(mod(y,7.),1.2);
  if(e&&kind<=SHELLGLOVE)
    c+=vec3(.02)*abs(sin(rest.x*.30)*sin((y+rest.x*.5)*.26));
  float arc=atan(rest.x,z)*165.;
  float s=ax<158.?mix(-40.,0.,ss(120.,158.,ax)):
    ax<329.?mix(0.,242.,ss(158.,329.,ax)):
    ax<513.?mix(242.,528.,ss(329.,513.,ax)):
    mix(528.,640.,ss(513.,620.,ax));
  float axisY=ax<329.?mix(1389.,1218.,ss(158.,329.,ax)):
    mix(1218.,1035.,ss(329.,513.,ax));
  bool redPanel=false;
  if(e){
    float bound=pwE(y), df=abs(arc), db=518.-df;
    if(kind==SHELLTORSO&&df<bound&&y>958.+.42*df) redPanel=true;
    if(kind==SHELLTORSO&&db<bound+64.&&y>945.+.18*db) redPanel=true;
    if(kind==SHELLTORSO&&z>0.&&df>bound+14.&&df<bound+88.&&
       y>1055.&&y<1375.) c=vec3(.243,.259,.298);
    if(kind==SHELLTORSO&&z>0.&&abs(df-bound)<2.6&&y>970.&&y<1440.)
      c*=.45;
    if(kind==SHELLTORSO&&z>0.&&df>bound+2.6&&df<bound+6.5&&
       y>1050.&&y<1400.) c=redDk;
  }else{
    float hw=pwA(y);
    if((kind==SHELLTORSO||kind==SHELLLEG)&&z>22.&&ax<hw&&
       y>932.+48.*pow(ax/140.,2.)&&y>900.) redPanel=true;
    if(kind==SHELLTORSO&&z<-22.&&ax<pwB(y)&&y>955.) redPanel=true;
    if(kind==SHELLTORSO&&z>0.&&ax>=hw&&ax<hw+40.&&y>1040.&&y<1390.)
      c=vec3(.173,.184,.220);
  }
  if(ax<215.&&y>1422.-.34*max(0.,ax-55.)&&y<1560.&&
     (kind==SHELLTORSO||kind==SHELLARM||kind==SHELLMASK)) redPanel=true;
  if(kind==SHELLARM&&s<74.&&y>axisY+14.) redPanel=true;
  float bandC=281.+(e?16.*sin(atan(y-axisY,z)):0.);
  bool band=kind==SHELLARM&&abs(s-bandC)<17.;
  if(band) redPanel=true;
  if(kind==SHELLGLOVE&&(ax>532.||(z>205.&&ax>455.))) redPanel=true;
  if(kind==SHELLMASK) redPanel=true;
  float cuff=362.+.38*z;
  if(e&&(kind==SHELLLEG||kind==SHELLBOOT)&&y<cuff&&y>14.) redPanel=true;
  if(!e&&kind==SHELLBOOT) redPanel=true;
  if(redPanel) c=red*(.97+.03*sin(rest.x*2.2)*sin(y*2.2));
  if(band&&abs(s-bandC-8.)<3.) c=black;
  if(e&&(kind==SHELLLEG||kind==SHELLBOOT)&&abs(y-cuff)<9.) c=black;
  if(e&&(kind==SHELLLEG||kind==SHELLBOOT)&&y<=14.) c=black*.6;
  if(!e&&kind==SHELLBOOT&&y>262.) c=black;
  if(!e&&kind==SHELLBOOT&&y<16.) c=black*.6;
  // Belt side tabs: black tab, red border (reference).
  float tabLo=e?118.:104., tabHi=e?172.:162.;
  if((kind==SHELLTORSO||kind==SHELLLEG)&&ax>tabLo&&ax<tabHi&&
     y>998.&&y<1032.&&z>20.)
    c=(y<1004.||y>1026.)?red:black;
  if(kind==SHELLGLOVE&&s>488.&&s<522.) c=grey;
  if(kind==SHELLGLOVE&&s>502.&&s<512.) c=red;
  // Method B pale web grid over red cloth.
  float u=kind==SHELLMASK?atan(rest.x,z)*86.:
    kind==SHELLARM?s:
    (kind==SHELLLEG||kind==SHELLBOOT)?
      atan(rest.x-sign(rest.x)*89.,z)*48.:arc;
  float v=kind==SHELLARM?atan(y-axisY,z)*48.:y;
  float su=kind==SHELLMASK?34.:44., sv=kind==SHELLMASK?36.:46.;
  float uu=u+(kind==SHELLMASK?26.:20.)*sin((v-1352.)/210.);
  float du=abs(fract(uu/su)-.5)*su;
  float vv=(v-1352.)+10.*cos(u/260.);
  float dv=abs(fract(vv/sv)-.5)*sv;
  float wd=min(du,dv);
  if(redPanel&&!(kind==SHELLMASK&&y<1490.)){
    if(wd<1.5) c=mix(c,pale,.16);
    if(wd<.6) c=mix(c,redDk,.26);
  }
  if(e&&kind==SHELLTORSO&&z>40.&&redPanel){
    float ao=1.-.10*ss(16.,4.,abs(y-1246.))*ss(180.,70.,abs(arc));
    ao*=1.-.13*ss(13.,4.,abs(y-1150.))*ss(130.,45.,abs(arc));
    ao*=1.-.11*ss(13.,4.,abs(y-1078.))*ss(120.,45.,abs(arc));
    ao*=1.-.09*ss(15.,5.,abs(arc))*ss(1420.,1300.,y);
    c*=ao;
  }
  // Method B emblems.
  if(kind==SHELLTORSO&&z>40.){
    float sd=spiderB(rest.xy,1352.,.36,1.);
    if(sd<1.3) c=mix(c,silver,.7);
    if(sd<.2) c=vec3(.141,.149,.180);
  }
  if(kind==SHELLTORSO&&z<-40.){
    float sd=spiderB(rest.xy,1300.,.62,.95);
    if(sd<1.8) c=mix(c,silver,.8);
    if(sd<.6) c=vec3(.933,.941,.957);
  }
  if(e&&(kind==SHELLLEG||kind==SHELLBOOT)&&y<50.&&abs(z-98.)<3.) c*=.55;
  if(e&&kind==SHELLMASK&&ax>70.&&y>1575.&&y<1670.&&z>-25.&&z<35.)
    c*=.60; // de-emphasize ears under the mask
  if(!e&&kind==SHELLMASK&&y<1570.&&z>25.) c*=1.10; // throat lift
  // Angular lenses.
  if(kind==SHELLMASK&&z>35.&&y>1570.&&y<1700.&&ax<95.){
    float sd=lensD(vec2(ax-37.,y-1628.));
    if(sd<4.5) c=vec3(.039,.039,.055);
    if(sd<.6){
      float g=.910+.086*ss(-26.,30.,y-1628.);
      c=vec3(g,g+.012,min(1.,g+.031));
    }
  }
  suitMat=vec2(.52,.34);
  return c;
}

bool bakedKind(int kind){return (kind>=BAKEDTORSO&&kind<=BAKEDMASK)||
  (kind>=SHELLTORSO&&kind<=SHELLMASK);}
vec3 suitDetail(vec3 dye,vec3 N,vec3 V,int kind){
  if(bakedKind(kind)&&((ffhMethod>.5&&ffhMethod<1.5)||(ffhMethod>4.5&&ffhMethod<5.5))) return ffhPanelRefine(kind,ffhMethod>4.5);
  if(bakedKind(kind)&&ffhReady>.5){
    vec2 fuv=clamp(ffhUV(kind),vec2(.001),vec2(.999));
    vec3 baked=texture2D(ffhMap,fuv).rgb;
    vec4 fnorm=texture2D(ffhNorm,fuv);
    float microFade=ss(14.,3.,length(toEye));
    N=perturbN(N,V,fuv*3.,fnorm.rgb*2.-1.,.62*microFade);
    // Sourced fabric weave over the bake, as the procedural suits get.
    vec4 weaveTex=texture2D(suitFabric,vec2(rest.x,rest.y)/70.);
    baked*=.95+.10*weaveTex.a*microFade;
    if(kind==BAKEDBOOT||kind==SHELLBOOT) baked*=mix(.25,1.,ss(8.,30.,rest.y)); // sole
    // Bend wrinkles over the bake at elbows, knees, hips, shoulders.
    float bendB=ss(64.,16.,abs(rest.y-505.))*step(abs(rest.x),220.)+
      ss(80.,22.,abs(abs(rest.x)-365.))*ss(300.,360.,abs(rest.x))+
      ss(70.,20.,abs(rest.y-985.))*.7;
    float foldsB=sin(rest.y*.5+noise(rest.xy*.02)*6.)*.5+.5;
    baked*=1.-.13*clamp(bendB,0.,1.)*ss(.55,.9,foldsB);
    suitMat=vec2(fnorm.a,mix(.42,.10,fnorm.a));
    if(ffhMethod>28.5){ // V3 proofs (FFH 29, Homecoming 30, Iron 31, Classic 32, Integrated 33, Across 34, Symbiote 35): pre-graded
      // deep crimson/charcoal, so only a mild grade -- the V2
      // double grade below crushed it to scarlet/near-black.
      float bl3=luma(baked);
      baked=clamp(bl3+(baked-bl3)*1.08,0.,1.);
      baked=clamp(.14+(baked-.14)*1.04,0.,1.);
    }else if(ffhMethod>16.5){ // Q + rolled suits: vibrant, contrasted
      float bl=luma(baked);
      baked=clamp(bl+(baked-bl)*1.22,0.,1.);
      baked=clamp(.14+(baked-.14)*1.10,0.,1.);
    }
    if(ffhMethod>26.5&&ffhMethod<27.5){ // Iron Spider V2 (method 27)
      // Its baked gold pinstripes vanish in game (Nathan's screenshot):
      // lift every gold-ish texel, then draw a bold gold spider and
      // panel piping over the atlas in anatomical space, so the gold
      // reads at distance whatever the atlas resolution.
      float goldish=ss(.30,.48,baked.r)*ss(.10,.20,baked.g)*
        ss(.30,.16,baked.b)*ss(1.6,2.4,baked.r/max(baked.b,.01));
      baked=mix(baked,vec3(1.,.68,.18),goldish*.55);
      int region=kind>=SHELLTORSO?kind-6:kind;
      float arcB=atan(rest.x,rest.z)*185.;
      float arcC=rest.z>0.?arcB:arcB-sign(arcB)*581.;
      float aaB=clamp(.6*max(fwidth(rest.x),fwidth(rest.y)),.5,4.);
      vec3 gold=vec3(1.02,.70,.20);
      float trim=0.;
      if(region==BAKEDTORSO){
        float sdB=spiderD(vec2(arcC,rest.y-(rest.z>0.?1300.:1258.)),
          rest.z>0.?1.12:1.32);
        trim=max(trim,ss(aaB,-aaB,sdB));
        if(rest.z>30.){ // piping round the red chest/ab panel
          float pipe=min(abs(abs(arcB)-104.),
            min(abs(rest.y-1412.),abs(rest.y-1002.)));
          trim=max(trim,ss(5.+aaB,5.-aaB,pipe)*
            ss(112.,100.,abs(arcB))*ss(972.,1002.,rest.y)*
            ss(1442.,1412.,rest.y));
        }
      }else if(region==BAKEDARM){
        float band=min(abs(abs(rest.x)-292.),abs(abs(rest.x)-462.));
        trim=max(trim,ss(6.+aaB,6.-aaB,band));
      }else if(region==BAKEDLEG){
        float stripe=abs(abs(rest.x)-170.);
        trim=max(trim,ss(5.+aaB,5.-aaB,stripe)*ss(-30.,10.,rest.z)*
          ss(260.,320.,rest.y)*ss(980.,920.,rest.y));
        trim=max(trim,ss(5.+aaB,5.-aaB,abs(rest.y-512.))*
          ss(30.,60.,abs(rest.x))*ss(190.,160.,abs(rest.x)));
      }else if(region==BAKEDBOOT){
        trim=max(trim,ss(5.+aaB,5.-aaB,abs(rest.y-268.)));
      }else if(region==BAKEDGLOVE){
        trim=max(trim,ss(6.+aaB,6.-aaB,abs(abs(rest.x)-502.)));
      }
      baked=mix(baked,gold,trim);
      suitMat=vec2(.34,.72); // armour, not cloth
    }
    return baked;
  }
  if(bakedKind(kind)){
    // Textures still loading: the procedural design stands in.
    if(kind>=SHELLTORSO) kind-=6;
    kind=kind==BAKEDTORSO?EMBLEMDARK:kind==BAKEDLEG?SUITLEG:
      kind==BAKEDGLOVE?GLOVE:SUIT;
  }
  float arc=atan(rest.x,rest.z)*185.;
  bool torso=kind>=EMBLEMDARK&&kind<=EMBLEMWHITE||kind==EMBLEMBOLD||kind==EMBLEMPINK||kind==EMBLEMBLACK;
  bool leg=kind==SUITLEG||kind==SUITLEGWEB||kind==SUITLEGPINK;
  vec2 coord=torso?vec2(arc,rest.y):
    leg?vec2(rest.x*1.35,rest.y):
    kind==GLOVE?vec2(abs(rest.x)*1.2,rest.y):
    vec2(abs(rest.x),rest.y+abs(rest.x)*.35);
  vec2 tile=coord/85.;
  vec4 texel=texture2D(suitFabric,tile);
  if(kind==SUITMETAL||kind==EMBLEMGOLD) texel=texture2D(suitMetal,tile);
  else if(kind==SUITGLOSS||kind==EMBLEMWHITE||kind==EMBLEMBLACK||kind==GLOVE)
    texel=texture2D(suitLeather,tile);
  float rough=texel.a;
  float microFade=ss(14.,3.,length(toEye));
  N=perturbN(N,V,tile,texel.rgb*2.-1.,(kind==SUITMETAL||kind==EMBLEMGOLD?.55:.85)*microFade);
  // Fold shading: stretched noise creases plus the baked occlusion.
  float crease=noise(vec2(coord.x*.012,coord.y*.045))*.5+
    noise(vec2(coord.x*.05,coord.y*.008))*.5;
  dye*=.90+.20*crease;
  dye*=.94+.12*texel.a;
  // Finer second weave octave and low-frequency wear, so the cloth
  // does not read as one repeating tile up close.
  vec4 fine=texture2D(suitFabric,tile*3.7+vec2(.31,.57));
  dye*=.96+.08*fine.a*microFade;
  float wear=noise(coord*.004+vec2(7.3,2.9));
  dye*=1.-.10*ss(.62,.85,wear);
  // Bend wrinkles: compressed bands where the suit folds -- elbows,
  // knees, shoulders, hips -- darkened in the groove, lit on the lip.
  float bend=0.;
  if(leg) bend=ss(70.,18.,abs(rest.y-505.));
  else if(!torso) bend=ss(90.,25.,abs(abs(rest.x)-352.));
  else bend=ss(80.,22.,abs(rest.y-1005.))*.7+ss(70.,20.,abs(abs(arc)-150.))*.6;
  float folds=sin(coord.y*.55+noise(coord*.02)*6.)*.5+.5;
  dye*=1.-.16*bend*ss(.55,.9,folds);
  dye+=vec3(.05)*bend*ss(.45,.1,folds);
  float aa=clamp(.6*max(fwidth(coord.x),fwidth(coord.y)),.35,4.);
  vec3 webCol=kind==EMBLEMPINK||kind==SUITLEGPINK?vec3(.98,.30,.60):
    kind==EMBLEMRED||kind==SUITLEGWEB?vec3(.72,.02,.09):
    kind==EMBLEMGOLD?vec3(.80,.56,.16):vec3(.015,.015,.02);
  float webAmt=kind==EMBLEMWHITE||kind==EMBLEMBLACK||kind==SUITGLOSS?0.:
    kind==EMBLEMBOLD?1.:.92;
  float emblemCover=0.;
  if(torso){
    // Classic: blue back panel, red spider. Others keep their dye.
    if(kind==EMBLEMBOLD&&rest.z<-30.) dye=vec3(.075,.14,.40);
    float d=webLines(coord,vec2(0.,1290.),46.);
    float groove=ss(2.6+aa,1.2-aa,d)*webAmt;
    float lip=ss(5.5+aa,3.2-aa,d)*ss(1.8-aa,3.4+aa,d)*webAmt;
    dye=mix(dye,webCol,groove*.88);
    dye+=vec3(.10,.09,.09)*lip;
    // Panel seams with stitch dashes: side, chest curve, waist.
    float sideSeam=abs(abs(arc)-148.);
    float chestSeam=abs(rest.y-(1408.-.0016*arc*arc));
    float waistSeam=abs(rest.y-1018.);
    float seam=min(sideSeam,min(chestSeam,waistSeam));
    // Black Symbiote is plain: no seams or stitching over the black.
    float plain=kind==EMBLEMBLACK?0.:1.;
    dye*=1.-.38*plain*ss(2.2+aa,.8-aa,seam);
    float stitch=ss(4.6+aa,3.4-aa,seam)*ss(2.4-aa,3.6+aa,seam)*
      step(.45,fract((arc+rest.y)/13.));
    dye+=vec3(.16)*plain*stitch;
    // The spider, crisp, front and back. Arc wraps at the back
    // (+-581mm), so centre it there for the procedural suits.
    float scale=kind==EMBLEMBLACK?1.65:kind==EMBLEMPINK?.95:kind==EMBLEMWHITE?1.5:kind==EMBLEMRED?1.08:
      kind==EMBLEMGOLD?.98:kind==EMBLEMBOLD?.88:.64;
    float arcC=rest.z>0.?arc:arc-sign(arc)*581.;
    float sd=kind==EMBLEMBLACK?
      blackSpiderD(vec2(arcC,rest.y-(rest.z>0.?1275.:1255.))*
        (rest.z>0.?1.:.93)):
      kind==EMBLEMPINK?spiderD(vec2(arcC,rest.y-(rest.z>0.?1292.:1252.)),
        scale*(rest.z>0.?1.:1.25)):
      rest.z>0.?spiderD(vec2(arc,rest.y-1292.),scale):
      spiderD(vec2(arc,rest.y-1252.),scale*1.25);
    if(kind==EMBLEMRED) sd+=(noise(coord*.09)-.5)*9.; // spray edge
    vec3 emblem=kind==EMBLEMPINK?vec3(.98,.30,.60):kind==EMBLEMWHITE||kind==EMBLEMBLACK?vec3(.94,.94,.96):
      kind==EMBLEMRED?vec3(.80,.02,.10):
      kind==EMBLEMGOLD?vec3(.88,.62,.20):
      kind==EMBLEMBOLD&&rest.z<-30.?vec3(.72,.05,.07):vec3(.02,.02,.03);
    float cover=ss(aa,-aa,sd);
    emblemCover=cover;
    dye=mix(dye,emblem,cover);
    dye+=vec3(.08)*ss(3.+aa,1.-aa,abs(sd)); // raised emblem lip
    // Iron waldoes, folded: four armoured ridges down the back.
    if(kind==EMBLEMGOLD&&rest.z<-30.){
      float ridge=ss(16.,6.,abs(abs(arc)-72.))+ss(16.,6.,abs(abs(arc)-128.));
      dye=mix(dye,vec3(.80,.56,.16),clamp(ridge,0.,1.)*.55*
        ss(1460.,1380.,rest.y)*ss(980.,1080.,rest.y));
    }
  }else if(leg){
    float d=lattice(coord,52.);
    float groove=ss(2.4+aa,1.1-aa,d)*(kind==SUITLEGWEB||kind==SUITLEGPINK?.95:.55);
    dye=mix(dye,webCol,groove*.85);
    float outer=ss(9.,3.,abs(abs(rest.x)-118.));
    dye*=1.-.30*outer; // outer seam
    float knee=ss(26.,8.,abs(rest.y-505.))*ss(30.,70.,rest.z);
    dye*=.92+.08*knee;
  }else{
    // Arms, gloves, neck seal.
    float d=lattice(coord,44.);
    float groove=ss(2.3+aa,1.-aa,d)*webAmt;
    dye=mix(dye,webCol,groove*.82);
    dye+=vec3(.07)*ss(5.+aa,3.-aa,d)*ss(2.-aa,3.5+aa,d)*webAmt;
    // Web-shooter device at the wrist (not on the plain black
    // suit): dark metallic cuff with segmented plating, a red
    // cartridge disc and a bright nozzle -- readable close-up
    // in first person (Nathan's TASM POV reference).
    float wrist=length(vec3(abs(rest.x)-505.,rest.y-1015.,rest.z-25.));
    float band=ss(46.,34.,wrist)*ss(16.,26.,wrist)*(kind==SUITGLOSS?0.:1.);
    float seg=.5+.5*sin(atan(rest.z-25.,rest.y-1015.)*6.);
    dye=mix(dye,mix(vec3(.07,.07,.09),vec3(.32,.34,.40),seg*.7),band*.92);
    dye=mix(dye,vec3(.55,.58,.66),band*ss(30.,20.,wrist)*ss(12.,18.,wrist)*.55);
    dye=mix(dye,vec3(.72,.06,.07),ss(13.,8.,wrist)*.92);
    dye=mix(dye,vec3(.85,.88,.95),ss(4.5,2.5,wrist));
  }
  float gloss=kind==EMBLEMBLACK?1.15:kind==SUITGLOSS||kind==EMBLEMWHITE?1.:
    kind==SUITMETAL||kind==EMBLEMGOLD?.85:kind==GLOVE?.45:.22;
  suitMat=vec2(mix(rough,.18,gloss*.75),mix(.10,.85,gloss));
  // Black Symbiote blue rim light (the reference's steel-blue edge):
  // a fresnel edge on the black cloth, never over the white spider.
  // EMBLEMBLACK/SUITGLOSS are its torso/arms; its legs and gloves are
  // the shared kinds, gated on the near-black dye.
  if(kind==EMBLEMBLACK||kind==SUITGLOSS||
     ((kind==SUITLEG||kind==GLOVE)&&luma(dye)<.05)){
    float rimB=pow(ss(.35,.98,1.-sat(dot(N,V))),1.6);
    dye=mix(dye,vec3(.10,.34,.62),rimB*.82*(1.-emblemCover));
  }
  return dye;
}

// A suit's mask, painted in anatomical space like a face: web lines in
// the trim colour over the suit-coloured cloth, and large white lenses
// with a trim ring. The lenses answer the same blink/expression
// uniforms as Spidermiles' own mask, so they close, narrow at speed and
// widen with recognition. kind picks the trim family (wardrobe.js).
vec3 maskPaint(vec3 c,vec2 p,float lamp,float sky,int kind){
  float x=abs(p.x), y=p.y;
  float aa=clamp(.45*max(fwidth(p.x),fwidth(p.y)),.075,5.);
  float light=sat(lamp*1.15+.12*sky+(1.-paint)*.7+studio*.55);
  // Iron Spider V2's baked mask takes gold webbing/frames too.
  bool ironV2Mask=ffhMethod>26.5&&ffhMethod<27.5;
  vec3 trim=ironV2Mask?vec3(.95,.65,.18):
    kind==MASKRED?vec3(.78,.03,.10):kind==MASKGOLD?vec3(.85,.62,.22):
    kind==MASKWHITE?vec3(.90,.90,.94):kind==MASKPINK?vec3(.98,.30,.60):vec3(.03,.03,.045);
  float seam=min(abs(sin(x*.055+(y-1510.)*.012)),abs(sin(x*.055-(y-1510.)*.012)));
  // MASKWHITE is the Black Symbiote mask: plain black, no webbing.
  c=mix(c,trim*(.35+.65*light),ss(.16,.02,seam)*(kind==MASKWHITE?0.:ironV2Mask?.30:ffhMethod>12.5?.06:.34));
  // Radial webbing from between the lenses, plus sourced fabric grain.
  float webD=webLines(vec2(p.x,y),vec2(0.,1622.),(kind==BAKEDMASK||kind==SHELLMASK)?31.:34.);
  c=mix(c,trim*(.30+.55*light),ss(2.2+aa,1.-aa,webD)*(kind==MASKWHITE?0.:ironV2Mask?.42:(kind==BAKEDMASK||kind==SHELLMASK)?(ffhMethod>12.5?.05:.18):.55));
  c+=vec3(.06)*(kind==MASKWHITE?0.:1.)*ss(4.6+aa,2.8-aa,webD)*ss(1.6-aa,3.+aa,webD);
  vec4 grain=texture2D(suitFabric,vec2(p.x,y)/62.);
  if(kind==MASKGOLD) grain=texture2D(suitMetal,vec2(p.x,y)/62.);
  c*=kind==MASKWHITE?.97+.06*grain.a:.90+.20*grain.a;
  float blink=sat(look.z);
  float narrow=sat(.45*look.w+.55*ss(1.4,3.2,motion.w));
  float open=(1.-.92*blink)*(1.-.38*narrow*(1.+.55*expressiveLenses))+.10*recognition.y*(1.+.8*expressiveLenses);
  bool bakedMask=kind==BAKEDMASK||kind==SHELLMASK;
  // FFH M-O lens variants: angular F polygon / superellipse teardrop
  // with a true black frame, replacing the round oval fill. P bakes
  // its lens into the atlas and never reaches here (call site skips).
  if(bakedMask&&ffhMethod>12.5&&(ffhMethod<15.5||ffhMethod>16.5)){
    float blinkL=sat(look.z);
    float narrowL=sat(.45*look.w+.55*ss(1.4,3.2,motion.w));
    float openL=max(.18,(1.-.92*blinkL)*(1.-.38*narrowL*(1.+.55*expressiveLenses))+.10*recognition.y*(1.+.8*expressiveLenses));
    bool v3Lens=ffhMethod>28.5&&ffhMethod<29.5; // FFH V3 only; Homecoming/Iron V3 (30/31) keep the standard lens
    bool symLens=ffhMethod>34.5&&ffhMethod<35.5; // Symbiote V3: larger angular frameless lens
    bool acrossLens=(ffhMethod>18.5&&ffhMethod<19.5)||(ffhMethod>25.5&&ffhMethod<26.5)||(ffhMethod>33.5&&ffhMethod<34.5); // Across/V2/V3: tall rounded oval, red rim
    vec2 lp=v3Lens?vec2(x-36.-look.x*2.2*(1.+.6*expressiveLenses),(y-1632.-look.y*2.5*(1.+.6*expressiveLenses))/openL)
      :symLens?vec2(x-38.-look.x*2.2*(1.+.6*expressiveLenses),(y-1626.-look.y*2.5*(1.+.6*expressiveLenses))/openL)
      :vec2(x-37.-look.x*2.2*(1.+.6*expressiveLenses),(y-1628.-look.y*2.5*(1.+.6*expressiveLenses))/openL);
    float sdL; float frameL;
    if(ffhMethod>13.5&&ffhMethod<14.5){ // N Super: superellipse
      vec2 qL=mat2(cos(.50),sin(.50),-sin(.50),cos(.50))*lp;
      float innerL=ss(6.,-14.,qL.x);
      qL.x+=.34*innerL*ss(4.,-25.,qL.y)*10.;
      qL.y-=.26*innerL*ss(2.,23.,qL.y)*14.;
      float rxL=qL.x<0.?13.5:17.5;
      float ryL=qL.y<0.?25.:23.;
      float rL=pow(pow(abs(qL.x)/rxL,3.2)+pow(abs(qL.y)/ryL,3.2),1./3.2);
      sdL=(rL-1.)*13.5; frameL=4.2;
    }else if(acrossLens){ // Across: tall rounded oval, red rim below
      sdL=lensDacross(lp);
      frameL=6.;
    }else if(symLens){ // Symbiote V3: large angular, near-frameless
      sdL=lensDsym(lp);
      frameL=2.;
    }else if(v3Lens){ // FFH V3: smaller slanted teardrop, frame
      // thick at the brow/outer edge tapering to the inner point.
      sdL=lensD3(lp);
      frameL=4.2+3.4*ss(-18.,22.,lp.y)+1.6*ss(0.,20.,lp.x);
    }else{ // M LensGeo / O RimFill: F angular polygon
      float scL=ffhMethod>16.5?1.04:ffhMethod>14.5?.92:1.;
      sdL=lensD(lp/scL)*scL;
      frameL=ffhMethod>16.5?6.:ffhMethod>14.5?7.5:5.;
    }
    float ringL=ss(frameL+aa,frameL-aa,sdL)*ss(-aa,aa,sdL);
    float lensL=ss(aa,-aa,sdL);
    vec3 whiteL=mix(vec3(.62,.74,.90),vec3(1.05,1.03,1.0),sat(.30+.70*light));
    whiteL*=.82+.36*ss(38.,-38.,lp.y);
    whiteL+=vec3(.16)*ss(3.,0.,abs(sdL+3.)); // inner bevel catch-light
    vec3 frameCol=(ffhMethod>18.5&&ffhMethod<19.5)||(ffhMethod>25.5&&ffhMethod<26.5)||(ffhMethod>33.5&&ffhMethod<34.5)?vec3(.90,.05,.12):
      ffhMethod>26.5&&ffhMethod<27.5?vec3(.98,.68,.20):
      ffhMethod>19.5&&ffhMethod<20.5?vec3(.90,.52,.10):vec3(.02,.02,.03);
    c=mix(c,frameCol*(.35+.65*light),ringL);
    c=mix(c,whiteL,lensL);
    c*=1.-.30*lineAA(y-1549.,.8,aa)*ss(24.,8.,x);
    return c;
  }
  float gaze=1.+.6*expressiveLenses;
  // Black Symbiote lenses (reference): large white angular teardrops,
  // inner edges near the centre line, pointed top and bottom, no
  // frame -- wider, taller and more tilted than the other masks.
  bool blackMask=kind==MASKWHITE;
  vec2 centre=bakedMask?vec2(37.+look.x*2.2*gaze,1628.+look.y*2.5*gaze)
    :blackMask?vec2(31.+look.x*2.2*gaze,1622.+look.y*2.5*gaze)
    :vec2(34.+look.x*2.2*gaze,1618.+look.y*2.5*gaze);
  vec2 q=vec2(x-centre.x,y-centre.y);
  float tilt=bakedMask?-.42:blackMask?-.40:-.15;
  q=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*q;
  float taper=bakedMask?1.+.85*ss(4.,-40.,q.y)+.55*ss(10.,40.,q.y)
    :blackMask?1.+1.15*ss(6.,-52.,q.y)+.75*ss(12.,52.,q.y)
    :1.+.32*ss(8.,-48.,q.y)+.14*ss(18.,48.,q.y);
  float d=bakedMask?length(vec2(q.x*taper/20.,q.y/(29.*max(.08,open))))-1.
    :blackMask?length(vec2(q.x*taper/32.,q.y/(54.*max(.08,open))))-1.
    :length(vec2(q.x*taper/25.5,q.y/(47.*max(.08,open))))-1.;
  float ring=ss(.17,.04,d)*ss(-.05,-.17,d);
  float lens=ss(.015,-.035,d);
  vec3 white=mix(vec3(.62,.74,.90),vec3(1.05,1.03,1.0),sat(.30+.70*light));
  white*= .82+.36*ss(38.,-38.,q.y); // convex lens shading
  white+=vec3(.20,.24,.28)*flick(q,vec2(-14.,30.),vec2(9.,-20.),4.2,aa);
  white+=vec3(.16)*ss(.10,.02,abs(d+.10)); // inner bevel catch-light
  if(blackMask) // steel-blue rim round the head's edge and crown
    c+=vec3(.05,.17,.34)*(ss(56.,90.,x)*ss(1490.,1580.,y)+
      ss(1690.,1760.,y)*ss(72.,18.,x));
  c=mix(c,blackMask?vec3(.02,.05,.10):trim*(.30+.70*light),ring);
  c+=vec3(.10)*ss(.22,.10,d)*ss(.02,-.06,d); // frame outer bevel
  c=mix(c,white,lens);
  c*=1.-.30*lineAA(y-1549.,.8,aa)*ss(24.,8.,x);
  return c;
}

// Lines are locked to the garment in millimetres. Fade the line screen
// when the weave approaches a pixel to keep it still through a stride.
float ruling(float along){
  float freq=fwidth(along);
  float cut=abs(fract(along)-.5);
  return (ss(.215+.35*freq,.105-.35*freq,cut)-.305)*ss(.55,.19,freq);
}
void main(){
  int kind=int(swatch.w+.5);
  if(kind==GONE) discard;
  // First person (fpBody=1, driven by the lens through the
  // player): the actual rigged body is drawn -- same model,
  // skeleton and equipped-suit materials as third person -- with
  // only the head hidden, since the eye sits inside it. Head
  // kinds (face, hair, every mask, raised hood) go whole, and
  // anything bound above the jaw line with them, so no hollow
  // mask shell can slice across the view; the neck seal, chest,
  // shoulders, arms, hands, torso, legs and feet all stay, which
  // is the body awareness looking down. Mirrors fpBodyVisible in
  // first-person.js. The depth material has no discard: the
  // shadow stays whole, head included.
  if(studio<.5&&fpBody>.5){
    bool headKind=kind==FACE||kind==COIL||(kind>=MASK&&kind<=MASKWHITE)||
      kind==BAKEDMASK||kind==SHELLMASK||kind==MASKPINK||kind==HOOD;
    if(headKind||rest.y>1505.) discard;
    // The jacket collar / bunched-down hood ring round the neck
    // is centimetres from the eye: looking down it filled the
    // screen as a giant hollow shell (Nathan 2026-12-26). Hide
    // cloth kinds bound above the chest; suit/neck beneath and
    // jacket body/sleeves below stay. Mirrors fpBodyVisible.
    if((kind==DENIM||kind==JACKET||kind==PRINT)&&rest.y>1420.) discard;
    // Clip guards: the eye is a few centimetres ahead of the
    // rig's eyes, so nothing legitimate is within 4cm of it --
    // a fragment that close is the neck/collar the eye has
    // entered mid-pose. Inside faces are only ever the far side
    // of a limb, torso or cloth sheet the camera is inside or
    // behind -- the hollow torso and the black sheet crossing
    // the frame (Nathan 2026-12-26) were backfaces. The body is
    // a closed mesh seen from its own head: every legitimate
    // surface is front-facing, so drop backfaces whole.
    // 14cm: a strike arm crossing the eye plane otherwise
    // stretches into a sheet filling the frame (capture
    // 2026-12-26); chest/hands legitimately sit beyond this.
    if(viewDepth<.14) discard;
    if(!gl_FrontFacing) discard;
  }
  vec3 N=normalize(surface);
  vec3 V=normalize(toEye);
  if(kind!=COIL && dot(V,N)<0.) N=-N;
  vec3 dye=swatch.rgb;
  bool skin=kind==FACE||kind==HAND;
  bool hair=kind==COIL;
  bool metal=kind==METAL||kind==SUITMETAL||kind==EMBLEMGOLD;
  bool suitKind=kind==SUIT||kind==SUITMETAL||kind==SUITGLOSS||kind==GLOVE||
    kind==SUITLEG||kind==SUITLEGWEB||kind==SUITLEGPINK||(kind>=EMBLEMDARK&&kind<=EMBLEMWHITE)||kind==EMBLEMBOLD||kind==EMBLEMPINK||kind==EMBLEMBLACK||
    (kind>=BAKEDTORSO&&kind<=BAKEDBOOT)||(kind>=SHELLTORSO&&kind<=SHELLBOOT);
  bool maskKind=(kind>=MASK&&kind<=MASKWHITE)||kind==BAKEDMASK||kind==SHELLMASK||kind==MASKPINK;
  bool cloth=kind==PRINT||kind==JACKET||kind==DENIM||suitKind||maskKind;
  // The customizer's studio: a fixed key up and to the camera's left and
  // no night, canyon shade or weather, whatever the city is doing.
  float studioAmt=studio;
  vec3 sunDir=mix(sun,normalize(vec3(V.x,.85,V.z)+vec3(-V.z,0.,V.x)*.55),studioAmt);
  float nightAmt=night*(1.-studioAmt);
  float litAmt=mix(lit,1.2,studioAmt);
  float pocketAmt=pocket*(1.-studioAmt);
  // Fair skin (Peter) under the violet-leaning skin light below turns
  // purple where deep skin (Rook, Nia) stays cinnamon: fade the violet
  // by the dye's fairness. Rook/Kai/Nia sit below the ramp, Tam at its
  // foot, Peter at its top.
  float fairSkin=skin?ss(.60,.85,luma(dye)):0.;
  bool ink=kind==INK||kind==STROKE;
  float pigment=0., ao=1.;
  if(kind==PRINT && gl_FrontFacing){
    vec4 design=texture2D(art,tex);
    if(min(min(tex.x,tex.y),min(1.-tex.x,1.-tex.y))>0.){
      pigment=design.a;
      dye=mix(dye,design.rgb,pigment);
    }
  }else if(kind==DENIM){
    float shade=luma(texture2D(scan,tex).rgb);
    float z=rest.z-(mix(-27.,23.,ss(229.,756.,rest.y))+sign(rest.x)*5.);
    vec2 map=(vec2(rest.x,1000.-rest.y)+vec2(200.,0.))/800.;
    vec3 front=texture2D(twill,map).rgb;
    vec3 back=texture2D(twill,map+vec2(.5,0.)).rgb;
    dye=mix(back,front,ss(-23.,18.,z))*(.92+.31*shade);
    float aa=clamp(.45*fwidth(z),.07,4.);
    float seam=z+9.+8.*ss(831.,471.,rest.y)+3.4*sin(.017*rest.y);
    float outer=ss(10.,26.,mark.x);
    dye*=1.-outer*ss(11.,3.,abs(seam))*.37;
    dye*=1.-outer*lineAA(seam-2.,1.4,aa)*.58;
    float thread=lineAA(seam+2.5,.98,aa)+lineAA(seam-7.,.75,aa);
    dye+=vec3(.28,.19,.19)*outer*thread*(.5+.5*ss(-.5,.5,sin(.91*rest.y)));
    ao=1.-.37*ss(745.,908.,rest.y)-.17*ss(59.,5.,abs(rest.x));
  }else if(kind==HAND){
    float shade=luma(texture2D(scan,tex).rgb);
    dye*=.86+.7*shade;
    ao=.52+.48*ss(1040.,993.,rest.y);
  }else if(kind==FACE){
    ao=(.48+.52*ss(1500.,1545.,mark.y))*(1.-.29*ss(51.,73.,abs(mark.x)));
  }else if(hair){
    ao=.53+.47*sat(mark.y);
  }

  suitMat=vec2(.8,.1);
  if(kind==SUITLEG||kind==SUITLEGWEB||kind==BAKEDLEG){
    float shade=luma(texture2D(scan,tex).rgb);
    dye*=.82+.55*shade;
    ao=.72+.28*ss(760.,920.,rest.y);
  }
  if((kind==BAKEDMASK||kind==SHELLMASK)&&ffhReady>.5)
    dye=(ffhMethod>.5&&ffhMethod<1.5)||(ffhMethod>4.5&&ffhMethod<5.5)?ffhPanelRefine(kind,ffhMethod>4.5):
      texture2D(ffhMap,clamp(ffhUV(kind),vec2(.001),vec2(.999))).rgb;
  if(suitKind) dye=suitDetail(dye,N,V,kind);
  if(bakedKind(kind)&&ffhReady>.5&&!((ffhMethod>.5&&ffhMethod<1.5)||(ffhMethod>4.5&&ffhMethod<5.5))){
    vec2 fuv=clamp(ffhUV(kind),vec2(.001),vec2(.999));
    vec4 fnorm=texture2D(ffhNorm,fuv);
    N=perturbN(N,V,fuv*3.,fnorm.rgb*2.-1.,.45*ss(14.,3.,length(toEye)));
  }
  if(kind==LEATHER){
    vec4 texel=texture2D(suitLeather,vec2(rest.x,rest.y)/70.);
    N=perturbN(N,V,vec2(rest.x,rest.y)/70.,texel.rgb*2.-1.,.6*ss(12.,3.,length(toEye)));
    dye*=.92+.16*texel.a;
  }
  float ndv=sat(dot(N,V));
  float diffuse=dot(sunDir,N);
  float edge=1.-ndv;
  vec3 worldPoint=cameraPosition-toEye;
  float visibility=1.;
  float shadow=nightAmt<.999?sunlit(worldPoint,N,visibility):1.;
  shadow=mix(shadow,1.,studioAmt); visibility=mix(visibility,1.,studioAmt);
  float available=litAmt*(1.-nightAmt)*(1.-.83*pocketAmt);
  float sunRim=available*mix(shadow,visibility,hair?.65:.19);
  float hot=available*shadow;
  float facing=dot(sunDir,V);
  float light=hot*sat(.04+.96*diffuse);
  float spec=dot(N,normalize(sunDir+V+.001));
  float sky=ss(-.63,.85,N.y);
  float cool=sat(dot(N,vec3(-.834,.503,.212)));
  float ground=ss(-.23,-.81,N.y);
  vec3 base=dye*(.49+.36*sky+light*.49);

  // Group the broad planes first. Grain is strongest on transitions, and
  // the warm key only gets its upper register on the actual silhouette.
  vec2 paper=vec2(rest.x+.59*rest.z,rest.y-.43*rest.z);
  vec2 warp=vec2(paper.x+.27*paper.y,paper.y-.42*paper.x);
  float scuff=noise(warp*vec2(.034,.12))-.5;
  float bristle=noise(warp*vec2(.084,.36))-.5;
  float tooth=.69*scuff+.31*bristle;
  float grainAxis=skin?rest.x-.78*rest.y:paper.x-.81*paper.y;
  float fibre=ruling(.198*grainAxis+.06*scuff);
  float key=diffuse+.061*tooth;
  float turn=ss(-.065,.14,key);
  float lamp=(.47*sat(key)+.28*turn+.25*ss(.57,.76,key))*hot;
  float soft=ss(-.42,.71,N.y)+.1*ss(.45,.78,cool);
  float block=ss(.24,.31,cool+.29*N.y+.074*tooth);
  float backlight=ss(.22,-.71,facing);
  vec3 bounce=vec3(.048,.063,.159)*(.28*block+.72*cool)*(.54+.38*sky);
  vec3 dusk=vec3(.006,.001,.02)+.028*soft+ground*vec3(.009,.019,.052);
  vec3 low=vec3(.42,.39,.58)+vec3(.17,.14,.15)*soft;
  vec3 beam=vec3(.43,.327,.14)*lamp;
  vec3 c=dye*(low+beam)+dusk+bounce;

  if(cloth){
    // A dark textile stays blue even when a broad face turns into the sun.
    vec3 indigo=vec3(.32,.29,.415)+vec3(.12,.115,.162)*soft;
    vec3 warm=vec3(.64,.39,.214)*lamp;
    vec3 reflected=dusk*.68+bounce*.77+vec3(.051,.005,.018)*lamp;
    vec3 nylon=dye*(indigo+warm)+reflected;
    float fold=ss(.46,.51,N.y+.19*cool+.057*tooth);
    nylon+=vec3(.036,.037,.081)*fold*ss(-.56,.41,diffuse+.4*sky);
    c=mix(nylon,c,max(pigment,ss(.2,.42,luma(dye))));
  }else if(kind==HOOD){
    // A crimson dye with magenta in the folds and hot coral ridges.
    float ridge=ss(.145,.22,N.y+.37*cool+.09*tooth);
    c=dye*(vec3(.57,.31,.58)+vec3(.19,.19,.15)*ridge+vec3(.34,.41,.18)*lamp);
    c+=vec3(.028,.004,.075)+bounce*.61+vec3(.108,.034,.026)*lamp;
  }else if(skin){
    // Cinnamon for deep skin; fair skin takes a warm neutral key instead,
    // with the violet fill and bounce faded out (see fairSkin above).
    vec3 cinnamon=mix(vec3(.275,.23,.43)+vec3(.181,.128,.151)*soft,
      vec3(.42,.33,.30)+vec3(.18,.13,.10)*soft,fairSkin);
    c=dye*(cinnamon+vec3(.458,.377,.23)*lamp);
    c+=(vec3(.039,.009,.062)+bounce*.98)*(1.-.8*fairSkin);
    c+=vec3(.098,.019,.012)*turn*(1.-.6*lamp)*hot;
    c+=vec3(.035,.018,.061)*ss(.35,.52,cool+.115*tooth)*soft*(1.-fairSkin);
  }else if(hair){
    c=dye*(.52+.18*sky+.55*lamp)+bounce*.175;
    c+=lamp*vec3(.069,.014,.007)*(.83+.39*tooth);
  }else if(ink){
    c=dye*(.81+.27*lamp)+.15*bounce;
  }
  if(metal){
    c+=vec3(1.,.68,.31)*(ss(.79,.86,spec)*.19+ss(.96,.98,spec)*.69)*hot;
    c+=.21*vec3(.64,.82,1.)*ss(.74,.83,edge);
  }
  if(suitKind||maskKind){
    // Material response: roughness-shaped sun specular plus a fresnel
    // sheen, so fabric, armour and symbiote read as different stuff.
    float glossPow=mix(110.,9.,suitMat.x);
    c+=vec3(1.,.92,.82)*pow(sat(spec),glossPow)*suitMat.y*hot*1.5;
    c+=vec3(.55,.65,.85)*pow(edge,3.)*suitMat.y*.35*(.35+.65*sky);
    c+=dye*pow(sat(spec),24.)*suitMat.y*.22*hot;
  }
  // A low, grazing sun draws a blade of light and one wider pink plane.
  float keySide=dot(N,sunDir-V*facing);
  float halo=ss(-.87,-.998,facing);
  float rimSide=ss(-.012-halo*.16,.24-halo*.16,keySide);
  float rimGate=ss(-.53,.21,diffuse+.57*keySide);
  float faceOn=ndv+.062*tooth;
  float reach=ss(.3,4.,length(toEye));
  float exposure=ss(.93,.2,pocketAmt);
  float rim=ss(.57+.084*reach,.13,faceOn);
  float seam=ss(.26+.095*reach,.092,faceOn);
  float energy=(.215+.81*backlight)*rimSide*rimGate*sunRim*exposure;
  if(hair) energy*=sat(.18+.91*mark.y);
  if(ink) energy*=.07;
  if(skin) energy*=.52;
  if(kind==DENIM)energy*=.52*ss(0.,79.,abs(rest.x))*ss(890.,827.,rest.y);
  if(kind==PRINT)energy*=.49*ss(881.,957.,rest.y);
  if(kind==JACKET) energy*=mix(1.,.34,ss(225.,394.,abs(rest.x)));
  if(kind==HOOD) energy*=.83;
  if(rest.y<284.) energy*=.57;
  vec3 glint=vec3(1.,.325,.113)*rim*.61+vec3(1.,.746,.42)*seam*.85;
  #ifdef SINGLE_SAMPLE
  // Without multisampling, a single flyaway can take over an entire pixel.
  if(hair){
    float wisp=ss(.49,.81,mark.y)*reach;
    glint=mix(glint,vec3(.58,.279,.119)*ss(.85,.24,faceOn),wisp);
  }
  #endif
  if(!skin&&!ink&&!hair){
    float streak=ss(.934,.948,spec+.023*tooth);
    c+=vec3(.14,.081,.085)*hot*streak*ss(.30,.85,edge);
    c+=vec3(.038,.054,.16)*ss(.67,.75,cool+.044*tooth)*ss(.32,.71,edge);
  }
  c*=ao*(1.-pocketAmt*(hair?.32:skin?.36:.49));
  c+=glint*energy*ao;
  // Warm scatter through the silhouette, with a cooler reflected edge on
  // the shaded side. The ear cup and crest carry the same blade of light.
  if(hair){
    float scatter=ss(.22,.8,edge)*ss(-.13,.3,keySide)*sunRim*backlight;
    c+=vec3(.30,.081,.021)*scatter*sat(mark.y);
    float facet=ss(.36,.49,N.y+.24*cool+.13*tooth);
    float crest=sat(.08+.96*mark.y)*(.59+.83*exposure);
    float curl=(.31*sky+.77*facet+.39*rim)*crest;
    vec3 reflected=mix(vec3(.164,.058,.12),vec3(.065,.108,.23),nightAmt);
    c+=reflected*curl*(.71+.49*tooth);
    c+=vec3(.063,.046,.147)*ss(.44,.88,cool)*crest*(.59+.73*tooth);
  }
  if(metal && rest.y>1520.){
    c+=dye*(.16+.11*sky)+vec3(.039,.015,0.);
  }
  if(cloth || kind==HOOD){
    float ridge=ss(.40,.64,edge)*ss(.42,.8,cool)*ss(.08,.73,N.y);
    c+=vec3(.031,.046,.115)*ridge*ao;
    float shoulder=ss(.38,.81,edge+.34*sky)*ss(-.17,.64,N.y+.16*tooth);
    c+=vec3(.082,.046,.125)*shoulder*ao*exposure*(1.-.73*lamp);
  }
  c+=pigment*dye*.129*(1.-lamp);
  // In blue hour the broad fill goes violet and the narrow rim cools.
  vec3 blue=vec3(.128,.255,.556)*ss(.1,.8,dot(N,vec3(.69,.625,-.356)));
  c*=mix(vec3(1.),vec3(.63,.71,1.08),nightAmt*(1.-.75*fairSkin));
  c+=blue*nightAmt*(1.-.7*fairSkin)*(.116*sky+.73*rim+.11*seam)*ao*exposure;
  // The city occupies the same value range as the coat. On a wide shot,
  // carry a side light into the planes behind the narrow contour. A passing
  // patch of sky can reflect off the fabric even in a street canyon.
  float distanceFade=ss(3.,9.,length(toEye));
  float rush=ss(3.8,21.,length(flow));
  float signal=sat(.22+.43*distanceFade+.58*rush);
  float reflectedSide=keySide+.57*N.y;
  float sunward=ss(-.24,.34,reflectedSide);
  float openness=ss(.86,.05,pocket);
  float facingUp=ss(-.33,.58,N.y+.14*tooth);
  float lightWrap=ss(.84,.39,faceOn)*(.33+.72*facingUp);
  float broken=ss(.48,.61,edge+.08*tooth)*(.25+.75*facingUp);
  float specular=.64*lightWrap+.36*broken;
  vec3 rose=mix(vec3(.63,.155,.14),vec3(.77,.33,.125),lit*visibility);
  vec3 duskRim=mix(vec3(.09,.28,.68),rose,sunward);
  vec3 nightRim=mix(vec3(.34,.10,.53),vec3(.12,.38,.88),sunward);
  float stroke=signal*openness*(.26+.74*ao)*(1.-.4*lamp);
  if(hair) stroke*=sat(.38+mark.y);
  if(ink) stroke*=.29;
  c+=mix(duskRim,nightRim,nightAmt)*specular*stroke;

  // A second pass in spot colours. Group the bent sleeve, folds and knee
  // into large planes. Follow the light with a stippled band just beyond
  // each plane. Dots live in the cloth and resolve into tone at distance.
  vec2 press=warp*.054;
  vec2 pitch=fwidth(press);
  float halfStep=max(pitch.x,pitch.y);
  float dotScreen=length(fract(press)-.5);
  float dotTone=mix(.19,ss(.32+.34*halfStep,.16-.34*halfStep,dotScreen),
                    ss(.53,.14,halfStep));
  float bend=.76*N.y+.42*keySide+.34*edge+.103*tooth;
  float plane=ss(.57,.68,bend);
  float sunScreen=dotTone*ss(.29,.45,bend)*(1.-.82*plane);
  float tip=ss(.91,1.,bend+.18*spec)*ss(.49,.86,edge);
  float skipped=ss(.21,.66,edge+.21*tooth);
  float opposing=ss(.41,.54,-.59*keySide+.28*N.y+.55*cool+.063*tooth);
  float inked=(.27+.82*signal)*exposure*ao;
  if(hair) inked*=.81*sat(.28+mark.y);
  if(ink) inked*=.1;
  if(skin) inked*=.62;
  if(metal) inked*=.55;
  vec3 accent=mix(vec3(.87,.22,.094),vec3(1.,.45,.117),lit*visibility);
  float red=.19*plane+.37*sunScreen+.31*tip;
  vec3 fill=mix(vec3(.09,.23,.52),vec3(.45,.15,.46),nightAmt);
  vec3 warm=mix(accent,vec3(.164,.445,.906),nightAmt);
  c+=inked*(warm*red+fill*(.12+.38*skipped)*opposing*(1.-.84*plane));
  if(kind==DENIM){
    // Pull a broad, angular reflection up each leg. The crease below
    // the knee interrupts it and the side seam catches the last colour.
    float calf=ss(471.,374.,rest.y);
    float thigh=ss(509.,602.,rest.y);
    float bias=abs(rest.y-476.)*.043;
    float outside=ss(7.,39.,mark.x+.09*(rest.y-479.)+11.*tooth);
    float hem=ss(237.,308.,rest.y)*ss(841.,719.,rest.y);
    float strand=ss(.20,.40,edge+.08*tooth+.087*outside);
    float scrape=ss(.105,.41,dot(N,vec3(-.81,.13,.57))+.09*tooth);
    float denimLight=(.36+signal*.55)*hem*(.43+.55*max(thigh,calf))*ao;
    vec3 dyeLight=mix(vec3(.124,.235,.586),vec3(.104,.32,.62),nightAmt);
    float chalk=ss(.05,.47,sin(bias*.94+.04*mark.x)+.34*tooth);
    c+=dyeLight*denimLight*(.28+.52*strand)*(.32+.39*scrape+.27*outside)*
       (.82+.18*chalk)*(1.-.72*lamp);
    c+=warm*denimLight*.14*strand*outside*sunward*(.51+.49*chalk);
  }
  if(kind==HOOD) c+=vec3(.22,.033,.048)*signal*(.51+.56*openness);
  if(skin) c+=vec3(.25,.107,.089)*signal*ao*(.57+.48*facingUp+.22*sky);
  if(kind==PRINT) c+=dye*pigment*(.29+.13*nightAmt)*signal;
  c=mix(base,c,paint);
  if(kind==FACE && rest.z>53.) c=portrait(c,mark,lamp,sky);
  if(maskKind && rest.z>40. && !(ffhMethod>15.5&&ffhMethod<16.5&&(kind==BAKEDMASK||kind==SHELLMASK))) c=maskPaint(c,mark,lamp,sky,kind);

  if(kind==HAND){
    float a=clamp(.45*max(fwidth(mark.x),fwidth(mark.y)),.005,2.);
    vec2 q=abs(mark);
    float shape=pow(pow(q.x,3.1)+pow(q.y,3.1),1./3.1);
    float nail=ss(1.+a,1.-a,shape)*ss(-.9,.9,polish.x)*ss(.38,.8,polish.y);
    vec3 lacquer=polish.y>2.5 ? vec3(.19,.81,.76) :
      polish.y>1.5 ? vec3(.84,.16,.085) : vec3(.12,.10,.21);
    c=mix(c,lacquer*(.43+.23*sky+.37*lamp)+vec3(.24,.17,.19)*ss(.78,.97,spec),nail);
    vec2 p=vec2(abs(rest.x)-541.,rest.z-152.);
    float fleck=lineAA(length(p-vec2(3.,9.)),1.54,1.1*a);
    fleck+=lineAA(length(p-vec2(8.,6.)),.75,a)+lineAA(length(p-vec2(9.,9.)),.88,a);
    fleck+=flick(p,vec2(1.,11.),vec2(11.,15.),1.21,a);
    c=mix(c,vec3(.14,.72,.71)*(.63+.46*lamp),sat(fleck)*ss(996.,1009.,rest.y));
  }
  #ifdef CITY_LIGHTS
  if(lightCount>0&&!ink){
    vec3 pool=vec3(0.);
    for(int i=0;i<6;i++){
      if(i>=lightCount) break;
      vec3 delta=lantern[i].xyz-worldPoint;
      float d2=dot(delta,delta);
      float range=1.-d2*lantern[i].w;
      if(range<=0.) continue;
      vec3 L=delta*inversesqrt(d2+.001);
      vec3 lightColour=flare[i].rgb*flare[i].w*range*range;
      float sheen=sat(dot(N,normalize(V+L+.001)));
      float hit=ss(.897,.971,sheen+.01*tooth);
      float diffuseLamp=sat(.12+.88*dot(N,L));
      vec3 diffuseTint=mix(dye,c,.47);
      vec3 fabricLamp=.62*diffuseTint+(hair?.033:.057);
      pool+=lightColour*(diffuseLamp*fabricLamp
        +hit*(metal?.57:skin?.05:.082)*(.43+.57*edge));
    }
    c+=pool*(.54+.58*nightAmt)*ao*(1.-.72*pocketAmt)*(1.-studioAmt);
  }
  #endif
  #ifdef PANELS
  if(!ink && panelCast[0].w+panelCast[2].w>.001){
    vec3 reflection=vec3(0.);
    for(int j=0;j<3;j++){
      vec4 m=panelCast[j];
      float faceLight=sat(dot(m.xyz,N)+.16*m.w);
      float line=ss(.28,.57,faceLight+.10*tooth)*ss(.17,.79,edge);
      reflection[j]=faceLight*(.172+.56*dye[j])+.315*line;
    }
    c+=reflection*(.41+.69*nightAmt)*(.3+.7*ao)*(1.-.64*pocketAmt)*paint*(1.-studioAmt);
  }
  #endif
  if(damp.y>0.&&studioAmt<.5){
    float height=worldPoint.y-damp.x;
    // Very low camera angles magnify small depth errors on the large
    // water plane. Keep the cut on the animated figure at the actual tide.
    if(height<-.0015) discard;
    float wet=ss(-.28,.91,damp.y+.16*scuff)*ss(0.,.33,damp.y);
    float glaze=ss(.48,.59,N.y+.33*edge+.17*cool+.094*tooth);
    float shine=ss(.86,.93,N.y+.3*rim+.14*tooth);
    float slick=ss(.904,.973,spec+.032*tooth)*hot;
    float varnish=wet*(hair?.33:skin?.21:ink?.12:suitKind||maskKind?.88:.68)*exposure;
    vec3 sheen=mix(vec3(.46,.57,.85),vec3(.19,.38,.81),night);
    c*=1.-.17*varnish;
    c+=varnish*(sheen*(.13*glaze+.24*shine)+.66*slick*vec3(1.13,.75,.36));
    float meniscus=ss(.032,.003,height+.016*tooth);
    vec3 waterlight=mix(vec3(.77,.74,.89),vec3(.31,.46,.76),night);
    c=mix(c,waterlight,.63*meniscus);
  }
  // Studio key and rim over the whole figure, warm from the key side and
  // cool at the silhouette, so every outfit and face reads bright and
  // true-coloured against the customizer's dark backdrop.
  if(studioAmt>0.){
    float keyAmt=sat(dot(N,sunDir));
    float rimAmt=edge*edge*sat(dot(N,normalize(vec3(-V.z,.3,V.x))));
    c*=1.+.38*studioAmt;
    c+=studioAmt*(dye*keyAmt*vec3(.50,.45,.39)+vec3(.30,.48,.68)*rimAmt*.6);
    // A softbox environment: suits and masks pick up a broad studio
    // reflection, strongest on metal and gloss, so they read as
    // materials under lights rather than flat paint.
    if(suitKind||maskKind){
      vec3 refl=reflect(-V,N);
      float softbox=ss(.15,.75,refl.y)*ss(.9,.2,abs(refl.x-.35));
      float glossAmt=metal?.85:kind==SUITGLOSS||kind==EMBLEMWHITE?.8:bakedKind(kind)?.55:.35;
      c+=studioAmt*softbox*glossAmt*mix(vec3(.35,.40,.52),dye*1.6,metal?.6:.25);
    }
  }
  float pressure=hair?.44:skin?.42:metal?.28:.65;
  float grain=1.+.114*tooth+.10*fibre*(1.-.63*ss(.11,.82,lamp));
  c*=mix(1.,grain,pressure*paint);
  // The opaque figure leaves a coverage mask for the final ink pass.
  gl_FragColor=vec4(max(c,vec3(.005)),0.);
}
`

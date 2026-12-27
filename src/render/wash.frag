uniform float time, wind, paint, night, coverage, cutoff;
uniform vec3 sun;
uniform vec4 tone, grade, weather, storm, day, extra;
uniform float real;
uniform sampler2D strokeSheet;
#ifdef MEMBRANE
uniform sampler2D feltWeather;
#endif
#ifdef CARD
uniform sampler2D card;
#endif
#ifdef SURFACES
uniform highp sampler2DArray weave;
#endif
uniform vec4 lantern[6], flare[6];
uniform sampler2D planarTex;
uniform float planarAmt;
uniform vec2 viewport;
uniform int lightCount;
varying vec3 vPoint, vForm, vTint, vSurface, vBoard;
varying vec2 vCard;
/* aerial */
/* shadows */

const float tileSize[16]=float[16](2.,2.4,2.,1.6,1.5,1.5,1.5,2.,3.,.6,1.,1.,3.,2.,1.,1.);
const float finish[16]=float[16](.11,.04,.098,.24,.36,.65,.135,.16,.69,.055,.152,.069,.105,.048,.43,0.);

vec3 lamplight(vec3 p,vec3 n,vec3 eye,vec3 base,float rough){
  vec3 lit=vec3(0.);
  for (int i=0;i<6;i++){
    if(i>=lightCount)break;
    vec3 d=lantern[i].xyz-p;
    float rad2=dot(d,d);
    float fang=max(0.,1.-rad2*lantern[i].w);
    vec3 l=d*inversesqrt(.001+rad2);
    float hot=max(dot(n,normalize(eye+l)),0.);
    hot*=hot; hot*=hot; hot*=hot;
    vec3 pool=flare[i].rgb*fang*fang*flare[i].w;
    lit+=pool*((.18+.82*max(0.,dot(n,l)))*(.10+.67*base)+rough*hot*hot*.75);
  }
  return lit;
}

// A printer's screen fixed to the surface. The grid doubles its spacing
// each time the distance doubles, so a dot keeps its size in the picture
// and never slides across the wall. Every second dot and line thins out
// on the way to the next octave. Returns the distance to the nearest dot
// and line in units of their full size, and the width of one pixel.
// w is the change of q across one pixel.
vec3 halftone(vec2 q,vec2 w,float dist){
  float octave=log2(max(dist,1.5)*tone.z);
  float fine=floor(octave),between=octave-fine;
  float cell=exp2(fine),grow=exp2(between);
  vec2 g=mat2(.7071,.7071,-.7071,.7071)*q/cell;
  vec2 id=floor(g+.5);
  vec2 odd=step(.25,fract(id*.5));
  float spot=length(g-id)/(grow*(1.-between*max(odd.x,odd.y))+.0001);
  float line=abs(g.x-id.x)/(grow*(1.-between*odd.x)+.0001);
  return vec3(spot,line,.6*(w.x+w.y)/(cell*grow));
}
float gray(vec3 c){return dot(c,vec3(.265,.61,.125));}

void main(){
  // Real lighting must not flatten if the global paint amount is lowered
  // to shed comic effects elsewhere; comic (real=0) is unchanged.
  float P=mix(paint,.92,real);
  vec3 p = vPoint;
  vec3 N = normalize(vForm);
  if(!gl_FrontFacing)N=-N;
  int k=clamp(int(vSurface.x+.5),0,15);
  vec3 base=vTint;
  float alpha=coverage;
#ifdef CARD
  vec4 mark=texture2D(card,vCard);
  if(mark.a<cutoff)discard;
#ifdef CARD_TRANSPARENT
  alpha*=mark.a;
#endif
  base*=mark.rgb;
#endif
  // Triplanar selection is based on the underlying surface. Vertically
  // brushed chalk on walls, long passes along the roof membrane on top.
  vec3 an=abs(N);
  vec2 page=(an.y>max(an.x,an.z))? vBoard.xz : (an.z>an.x?vBoard.xy:vBoard.zy);
  vec3 toCamera=cameraPosition-p;
  float dist=length(toCamera);
  vec3 eye=toCamera/max(.0001,dist);
  vec4 w=vec4(.5);
#ifdef SURFACES
  w=texture(weave,vec3(page/tileSize[k],float(k)));
#endif
  vec4 b=texture2D(strokeSheet,page*vec2(.203,.174));
  vec4 s=texture2D(strokeSheet,page*vec2(.051,.067)+.52);
  float wash = ((b.r-.49)*.39+(s.g-.49)*.35+(b.g-.49)*.135);
  float chisel=b.b-.5;
  vec3 dx=dFdx(p), dy=dFdy(p);
  float height=(w.b-.5)*.006+(b.g-.5)*.005;
  vec3 u1=cross(dy,N),u2=cross(N,dx);
  float det=dot(dx,u1);
  vec3 scratch=(dFdx(height)*u1+dFdy(height)*u2)*sign(det)/max(.000001,abs(det));
  float relief = (k==8||k==9||k==11)?.04:(k==5?.39:1.);
  vec3 n=normalize(N-scratch*relief*(1.-smoothstep(8.,36.,dist)));
  float grip=vSurface.z;
  float glow=vSurface.y;
  if(k==15&&glow==0.)glow=1.;
  if(glow<0.)glow=-glow*mix(.35,1.,night);
  float spec=finish[k]*(w.a*1.58+.21);
  float glass=k==8?1.:0.;
#ifdef CARD
  if(k==8&&glow>.3&&tone.w>.001){
    // The same few rooms repeat along a block. Give each its own lamp:
    // most amber, some paper white, a television, a neon sign next door.
    float room=fract(dot(floor(vTint*255.+.5),vec3(.1031,.11369,.13787))+glow*7.31);
    float second=fract(room*17.37+.31);
    vec3 lamp=room<.6?mix(vec3(1.12,.74,.42),vec3(1.1,.9,.6),second):
      room<.73?vec3(.9,.97,1.1):room<.83?vec3(.5,.95,1.06):
      room<.91?vec3(1.14,.56,.84):room<.95?vec3(.78,1.06,.56):vec3(1.2,.52,.3);
    float watching=room>=.73&&room<.83?.78+.22*step(.42,fract(time*(.7+2.6*second)+room*9.)):1.;
    base=mix(base,gray(base)*lamp*1.18,tone.w*.66);
    glow*=mix(1.,(.52+.95*second)*watching,tone.w);
  }
#endif
  float strength=mix(1.,.45,glass);
  float silk= k==10 ? .52:0.;
  base*=1.+strength*((w.r-.5)*.88+wash*P);
  base+=strength*(w.g-.5)*vec3(.135,.016,-.10)*(.38+.62*base);
  float subtle=1.-smoothstep(.35,1.,glow);
  float sunDot=dot(n,sun);
  float face=dot(N,sun);
  float openSky = clamp(n.y*.51+.49,0.,1.);
  float above = smoothstep(-19.,7.,p.y);
  float pen = (b.a-.5)*.11*P;
  float solid=smoothstep(-.03,.12,face+pen);
  float peak=max(0.,dot(eye,sun));
  float shadow=1.;
  if(subtle>.001&&night<.999)shadow=sunlit(p,N);
  // Overcast/rain: cast shadows wash out instead of staying hard-edged,
  // and direct sun dims under a cloud deck instead of shining through
  // a storm at full strength (gentler in Comic, full in Real).
  shadow=mix(shadow,.72+.28*shadow,clamp(storm.y*.65+weather.x*.35,0.,1.));
  float bright=(1.-night)*shadow*(1.-.40*storm.y*(.35+.65*real));
  float edge=1.-clamp(dot(eye,n),0.,1.);
  float rim=edge*edge;
  float facing=max(0.,sunDot);
  float exposure=mix(facing,solid*(.42+.65*facing),P);
  exposure+=silk*.78*smoothstep(.05,.5,-sunDot);
  float brightness=bright*exposure;
  // Blue skylight, red brick bounce, the reflected blue of the street.
  vec3 irradiance=mix(vec3(.478,.343,.452),vec3(.54,.713,.876),openSky);
  irradiance=mix(irradiance,vec3(.212,.246,.505)+vec3(.086,.106,.19)*openSky,night);
  // Comic daytime (see sky.js): the sunset ambient — violet shade,
  // pink bounce, orange sun — is wrong under a high sun. By elevation
  // it becomes blue skylight and a warm-white sun, so noon in Comic
  // reads as noon; at sunset comicDay is 0 and nothing changes.
  float comicDay=smoothstep(.06,.50,day.x)*(1.-real);
  irradiance=mix(irradiance,
    mix(vec3(.42,.50,.62),vec3(.52,.68,.92),openSky)*1.12,comicDay);
  irradiance*=mix(vec3(.768,.779,.897),vec3(1.),above);
  float bounced=clamp(-sunDot*.35+.38,0.,1.);
  vec3 bounce=mix(vec3(.046,.019,.042),vec3(.013,.098,.158),smoothstep(-6.,7.,p.y)*bounced);
  vec3 ambient=base*irradiance+bounce*(.48+base*.7);
  ambient+=vec3(.064,.009,.026)*max(0.,n.x)*(.52+.48*above)*(1.-night)*(1.-comicDay);
  vec3 sunColor=mix(vec3(.902,.617,.39),vec3(.917,.52,.221),P);
  sunColor=mix(sunColor,vec3(1.04,.93,.78),comicDay);
  vec3 direct=brightness*(base+.067)*sunColor;
  float geometric=max(0.,dot(N,normalize(eye+sun)));
  float radial=dot(n,normalize(eye+sun));
  float specular=pow(max(0.,radial),mix(23.,90.,glass));
  float ribbon=smoothstep(.14,.37,specular+chisel*.29+b.b*.04);
  float kiss=smoothstep(.935,.995,geometric+chisel*.035);
  float tap=spec*mix(specular,mix(ribbon*.72,specular,.52)+kiss*.18,P);
  vec3 skyglaze=vec3(.163,.277,.431)*spec*(.125+openSky+.24*night)*(.38+rim);
  float rose=pow(peak,6.);
  vec3 solar=mix(vec3(1.56,.767,.34),vec3(1.45,1.28,1.02),comicDay)*bright*max(solid,silk*.82);
  vec3 glints=solar*(1.545*tap+rim*rim*(.062+spec*.45+rose*.29));
#if defined(CARD) && !defined(CARD_TRANSPARENT)
  if(k==8)glints*=smoothstep(.62,1.,mark.a);
#endif
  // Flint on the turned metal, the blue violet of the city in window panes.
  vec3 fresnel=skyglaze*(.64+paint*(b.r-.5)*.98);
  vec3 lit=ambient+direct+glints+fresnel;
#ifdef MEMBRANE
  // Dark matte bitumen, repaired with a much glossier tar. The water
  // sheen follows the light vector, broken into brush-length reflections.
  vec2 roof=(p.xz+vec2(18.,31.))/60.;
  vec4 stain=texture2D(feltWeather,roof+vec2(b.g-.5,s.r-.5)*.003);
  vec4 dash=texture2D(strokeSheet,page*vec2(.193,.973)+.147);
  float grit=(s.b-.5)*.31+(w.r-.5)*.48+(b.a-.5)*.42;
  float pool=stain.r+grit+(dash.a-.5)*.35;
  float wet=smoothstep(.24,.47,pool);
  float slick=smoothstep(.61,.69,pool);
  float repair=clamp(stain.g*1.17,0.,1.);
  vec2 boundary=p.x>18.?vec2(min(p.x-22.,40.-p.x),min(p.z+29.,25.-p.z)):
    vec2(16.-abs(p.x),p.z>0.?min(25.-p.z,p.z-2.):min(-9.-p.z,p.z+29.));
  float cove=smoothstep(.13,1.15,min(boundary.x,boundary.y)+.28*grit);
  vec3 felt=ambient*(.92-.16*repair)+direct*.48+fresnel*.49;
  float soft=specular*(.62+.52*grit+.48*chisel);
  float gleam=smoothstep(.855,.994,peak+.075*grit+.048*chisel);
  float metallic=pow(max(0.,dot(n,normalize(eye+sun))),8.);
  felt+=solar*(.065*soft+.062*gleam*(.38+rim)+.026*metallic+
    .06*repair*soft+.009+smoothstep(.72,.94,w.a)*.17);
  felt+=vec3(.12,.08,.101)*grit;
  felt*=.69+.31*cove;
  vec3 ray=reflect(-eye,vec3(0.,1.,0.));
  float halfSky=clamp(.28+rim*.77,0.,1.);
  float west=pow(max(0.,dot(ray,sun)),5.);
  vec3 cooled=vec3(.187,.265,.46)+vec3(.42,.163,.028)*west;
  cooled=mix(cooled,vec3(.089,.135,.308),night);
  vec3 reflection=cooled*(.25+halfSky)+solar*(.195*gleam+.22*soft+.06*metallic);
  reflection+=vec3(.2,.15,.068)*(dash.b-.5);
  felt=mix(felt,felt*.72+reflection*.16,wet);
  felt=mix(felt,felt*.43+reflection*.49,slick);
  felt+=solar*slick*step(.564,dash.a+grit)*pow(max(0.,dot(ray,sun)),215.)*.72;
  vec3 flakes=mix(vec3(.98,.365,.21),vec3(.29,.74,.73),step(.04,b.g-.5));
  lit=mix(felt,flakes*(.46+bright*.53),smoothstep(.32,.49,stain.b+grit*.35));
#endif
  float sunny=solid*bright;
  // Work out where the screens can print before paying for them: the
  // turn of a round form, a cast shadow and the rim of a lamp's pool.
  // Most of a picture is none of these.
  // Where no screen is printed at all (tone, the same for the whole picture)
  // none of it is worked out.
  vec3 mesh=vec3(1.,1.,.01);
  bool screens=tone.x+tone.y>0.;
  float printed=0.,graze=0.,hatching=0.;
  vec2 pageStep=vec2(0.);
  if(screens){
    printed=(tone.x+tone.y)*(1.-smoothstep(260.,520.,dist))*smoothstep(.07,.3,abs(dot(N,eye)));
    pageStep=fwidth(page);
    vec3 turnOfForm=fwidth(N);
    float curved=smoothstep(.0008,.006,turnOfForm.x+turnOfForm.y+turnOfForm.z);
    graze=curved*shadow*smoothstep(-.12,.02,sunDot)*(1.-smoothstep(.0,.6,sunDot));
    graze*=(1.-night)*(1.-.8*glass)*subtle;
    float fallen=solid*(1.-shadow)*(1.-night);
    hatching=fallen*subtle*(1.-.7*glass)*(1.-smoothstep(70.,190.,dist));
  }
  vec3 lampPool=vec3(0.);
  float poolRim=0.;
  if(lightCount>0 && dist<50.){
    lampPool=lamplight(p,n,eye,base,spec)*(.49+.69*night)*(1.-smoothstep(30.,50.,dist));
    if(screens){
      float pool=gray(lampPool);
      poolRim=smoothstep(.003,.02,pool)*(1.-smoothstep(.04,.26,pool));
    }
  }
  if(printed*(tone.x*(graze+poolRim)+tone.y*hatching)>.004)mesh=halftone(page,pageStep,dist);
  if(grade.x>.001){
    // Group the tones. Shade leans to one family of violet and blue
    // whatever the wall is made of, and sunlight to one of peach.
    float shade=(1.-clamp(brightness*1.7,0.,1.))*(1.-night)*grade.x*strength;
    vec3 cool=mix(vec3(.50,.30,.80),vec3(.34,.34,.88),openSky*openSky);
    cool=mix(cool,vec3(.72,.24,.62),.4*bounced*(1.-above));
    float body=gray(lit);
    // Shade is never grey or black: the darkest tones are lifted into
    // the same violet.
    lit=mix(lit,cool*body*2.05+lit*.22,.50*shade)+cool*.045*shade*(1.-.6*glass);
    // Down between towers the shade is high in key: the road is a pale
    // lavender under the open sky and the walls a lighter violet.
    float canyonShade=clamp((night-mist.y)*5.,0.,1.)*shade;
    lit+=mix(vec3(.05,.035,.09),vec3(.18,.15,.29),openSky*openSky)*canyonShade*(1.-.7*glass);
    vec3 peach=vec3(1.22,.80,.56)*gray(lit);
    lit=mix(lit,peach,.24*clamp(brightness,0.,1.)*grade.x*strength*(1.-.6*glass));
  }
  if(grade.y>.001){
    // The edge of a cast shadow burns red before it turns violet.
    float ember=sunny*4.*shadow*(1.-shadow)*smoothstep(.02,.2,face);
    lit+=grade.y*ember*(base*.55+.2)*vec3(1.35,.22,.06);
  }
  if(glass>.5&&grade.z>.001&&glow<.3){
    // Dark panes mirror the evening: a hot band toward the sun, blue
    // overhead and the stepped shadow of the block across the street.
    vec3 ray=reflect(-eye,N);
    ray.xy+=(w.rg-.5)*.07;
    vec2 az=ray.xz*inversesqrt(dot(ray.xz,ray.xz)+.0001);
    float west=dot(az,normalize(sun.xz))*.5+.5;
    west*=west;
    vec3 low=mix(mix(vec3(.46,.47,.90),vec3(1.42,.60,.34),west),vec3(.15,.19,.46)+vec3(.34,.10,.05)*west,night);
    low=mix(low,vec3(.52,.70,.95),comicDay*.75);
    vec3 high=mix(vec3(.20,.24,.58),vec3(.05,.07,.21),night);
    float steps=floor(atan(ray.x,ray.z)*7.+floor(p.y*.035)*1.7);
    float skyline=-.1+.2*fract(sin(steps*12.9898)*43758.5453);
    vec3 mirror=mix(low,high,smoothstep(.02,.62,ray.y));
    float blocks=1.-smoothstep(skyline-.012,skyline+.012,ray.y);
    mirror=mix(mirror,mix(vec3(.14,.11,.34),vec3(.035,.045,.12),night)+.3*bounce,blocks*.8);
    // Two broad bars of shine cross the wall and slide as we pass.
    float bars=sin((page.x+.55*page.y)*.21+dot(eye.xz,vec2(N.z,-N.x))*5.+eye.y*3.);
    mirror+=(.5*low+.1)*(.22*smoothstep(.72,.8,bars)+.12*smoothstep(-.96,-.9,-bars)*step(bars,-.9));
    float glance=1.-clamp(dot(eye,N),0.,1.);
    float amount=grade.z*(.5+.4*glance*glance)*mix(1.,.55,smoothstep(160.,520.,dist));
    // PC grade (full quality + Real, extra.w): glass towers
    // mirror sky and city like the reference -- stronger
    // fresnel reflection, per-tower tint variation, sharper
    // reflected skyline steps and a sun glint path. Same
    // shader, no extra passes; lower levels unchanged.
    if(extra.w>.001){
      // Environment-probe reflection, adapted from the
      // marginsystems threejs-game-rendering optics guidance
      // (MIT): a plausible reflected world -- sky gradient,
      // cloud bands, a reflected skyline with lit windows and
      // mullion streaks -- instead of a flat tint. Analytic
      // probe, no extra pass or draw calls; a planar mirror
      // pass over a whole city is not perf-viable here.
      float tower=fract(sin(dot(floor(p.xz/23.),vec2(12.9898,78.233)))*43758.5453);
      vec3 tint=mix(vec3(.82,.92,1.08),vec3(1.06,.97,.88),tower);
      float fres=.35+.65*pow(glance,2.2);
      mirror*=tint*(1.15+.5*fres);
      // Cloud bands in the reflected sky, drifting slowly.
      float cloudBand=sin(ray.y*22.+sin(atan(ray.x,ray.z)*3.+time*.01)*1.7);
      mirror+=vec3(.10,.11,.12)*smoothstep(.25,.9,cloudBand)
        *smoothstep(.03,.3,ray.y)*(1.-night*.75);
      // Lit windows in the reflected skyline blocks.
      vec2 winGrid=vec2(atan(ray.x,ray.z)*46.,ray.y*90.);
      vec2 winCell=floor(winGrid);
      float winHash=fract(sin(dot(winCell,vec2(12.9898,78.233)))*43758.5453);
      float winLit=step(.86,winHash)*blocks
        *step(abs(fract(winGrid.x)-.5),.3)*step(abs(fract(winGrid.y)-.5),.32);
      mirror+=vec3(1.,.72,.42)*winLit*(.12+.55*night);
      // Vertical mullion streaks slide across the pane as we pass.
      float mullion=smoothstep(.92,1.,sin(page.x*2.4+eye.x*1.3));
      mirror*=1.-.18*mullion;
      mirror+=solar*pow(max(0.,dot(ray,sun)),24.)*.8;
      mirror+=solar*pow(max(0.,dot(ray,sun)),180.)*1.6;
      amount=min(1.,amount*(1.35+.45*fres));
      // Planar reflection: the actual mirrored city (render/planar.js),
      // sampled screen-space; the analytic probe stays as the fallback
      // where the planar pass is shed or the sample is empty sky.
      if(planarAmt>.001){
        vec2 suv=gl_FragCoord.xy/max(viewport,vec2(1.));
        vec3 planar=texture2D(planarTex,vec2(suv.x,1.-suv.y)).rgb;
        mirror=mix(mirror,planar*1.25,planarAmt*.62*fres);
      }
    }
    lit=mix(lit,mirror*(.74+.52*w.a),amount)+glints*.35*amount;
  }
  if(tone.x>.001&&mesh.z<.5){
    // Dots where the light is glancing, growing toward the shade.
    // A flat wall is one tone and stays clean. Dots belong to the
    // turn of a tank, a pipe or a dome, where the light falls away.
    float r=.5*sqrt(graze)*(1.-smoothstep(.22,.5,mesh.z));
    float ink=tone.x*printed*(1.-smoothstep(r-mesh.z,r+mesh.z,mesh.x))*smoothstep(.01,.08,graze);
    lit*=mix(vec3(1.),vec3(.66,.46,.62),.6*ink);
  }
  if(tone.y>.001&&mesh.z<.5){
    // Lines across a cast shadow.
    float weight=hatching;
    float r=(.04+.1*weight)*(1.-smoothstep(.2,.5,mesh.z));
    float ink=tone.y*printed*(1.-smoothstep(r-mesh.z,r+mesh.z,mesh.y))*smoothstep(.02,.2,weight);
    lit*=mix(vec3(1.),vec3(.56,.5,.84),.3*ink);
  }
  if(tone.x>.001&&mesh.z<.5&&poolRim>.01){
    // A pool of lamplight breaks into dots at its rim.
    float r=.52*sqrt(poolRim)*(1.-smoothstep(.22,.5,mesh.z));
    lampPool*=1.-.8*tone.x*printed*(1.-smoothstep(r-mesh.z,r+mesh.z,mesh.x));
  }
  lit+=lampPool;
  // Snow cover amount on this surface, shared by both styles. Thin
  // cover is patchy (texture noise decides where it holds) and only
  // settles on near-flat surfaces; as cover deepens it grips shallower
  // slopes and fills in, so accumulation and melt read as a process
  // with edges, not a flat white fade. storm.w is the accumulated
  // cover from atmosphere.js, building/melting over minutes.
  float snowAmt=0.;
  if(storm.w>.01&&glass<.5){
    float snowPatch=b.r*.5+s.g*.5;
    float slopeThresh=mix(.92,.38,storm.w);
    float slope=smoothstep(slopeThresh-.18,slopeThresh+.12,N.y);
    snowAmt=storm.w*slope*smoothstep(.16,.58,storm.w+.38*(snowPatch-.5));
    // Wind-driven rime clings a little to steep faces in a deep cover.
    snowAmt+=storm.w*.10*smoothstep(.15,.55,abs(N.y))*(1.-slope)
      *clamp(storm.x,0.,1.);
    snowAmt=clamp(snowAmt,0.,1.);
  }
  // Realistic grade: neutral physical light, wet darkening and gloss.
  // (Snow and lightning are applied after the wet layer, both styles.)
  if(real>.001){
    vec3 physBase=mix(base,vec3(gray(base)),.16);
    vec3 skyLight=mix(vec3(.16,.19,.30),vec3(.42,.50,.62),smoothstep(-.2,.75,day.x));
    // Real sunset was starved: at elevation 0 skyLight is ~(.19,.23,.34),
    // roofs get no direct sun (facing~0), and the grade below multiplied
    // by .87 — shade and rooftops went near-black. A warm dusk ambient,
    // a stronger raking direct and a grade lift, all keyed to duskAmt
    // (1 at sunset, 0 by mid-morning and at midnight), restore the
    // golden-hour light without touching noon or night.
    float duskAmt=1.-smoothstep(.02,.42,abs(day.x+.03));
    skyLight+=vec3(.22,.12,.05)*duskAmt*(1.-storm.y*.5);
    skyLight*=1.-.28*storm.y; // overcast sky gives less, greyer light
    skyLight=mix(skyLight,vec3(gray(skyLight)),storm.y*.45);
    vec3 sunLight=mix(vec3(1.05,.55,.30),vec3(1.02,.94,.84),smoothstep(0.,.65,day.x));
    vec3 phys=physBase*(skyLight*(.35+.75*openSky)
        +bright*facing*sunLight*(1.25+.60*duskAmt)*(1.-.40*storm.y))
      +glints*(.65+weather.w*.9)+lampPool+fresnel*.7;
    if(extra.w>.001){
      // Six-direction light probe, adapted from the
      // marginsystems threejs-game-rendering lighting recipe
      // (MIT): hemisphere samples reduced to directional
      // irradiance by squared normal components. The bake in
      // the recipe is static; here the six probe colours are
      // analytic and keyed to sun elevation, so bounce tracks
      // the dynamic day/night cycle -- sky from above, street
      // bounce from below, warm toward the sun, cool opposite.
      float dayAmt=smoothstep(-.04,.38,day.x);
      vec3 probeUp=mix(vec3(.10,.14,.30),vec3(.34,.46,.66),dayAmt);
      probeUp=mix(probeUp,vec3(.03,.05,.13),night);
      vec3 probeDown=mix(vec3(.16,.10,.08),vec3(.30,.27,.24),dayAmt);
      probeDown=mix(probeDown,vec3(.05,.05,.08),night);
      vec3 probeSun=mix(vec3(.62,.30,.14),vec3(.55,.48,.38),dayAmt)
        *(1.-storm.y*.55)*(1.-night*.85);
      vec3 probeAnti=mix(vec3(.20,.22,.40),vec3(.34,.42,.56),dayAmt);
      probeAnti=mix(probeAnti,vec3(.04,.06,.14),night);
      vec2 sunAz=sun.xz*inversesqrt(dot(sun.xz,sun.xz)+.0001);
      float towardSun=dot(normalize(n.xz+vec2(.0001)),sunAz)*.5+.5;
      vec3 probeSide=mix(probeAnti,probeSun,towardSun*towardSun);
      vec3 n2=n*n;
      vec3 probe=probeUp*max(n.y,0.)*n2.y+probeDown*max(-n.y,0.)*n2.y
        +probeSide*(n2.x+n2.z);
      // Bounce replaces part of the flat ambient rather than
      // stacking on it, so shade gains direction, not brightness.
      phys+=physBase*(probe-skyLight*.55)*.85*shadow;
    }
    lit=mix(lit,phys,real*.84);
    lit*=1.-.26*weather.w*(1.-glass)*(1.-snowAmt*.85);
    lit*=mix(1.,.80+.40*smoothstep(-.25,.8,day.x)+.22*duskAmt,real);
  }
  // Wet ground and puddles on up-facing surfaces (streets and roofs in
  // both cities, both styles). weather.w is accumulated wetness, so
  // puddles linger after rain stops; weather.x drives live ripples.
  if(weather.w>.01&&glass<.5){
    float upFace=smoothstep(.45,.92,N.y);
    float wetAmt=weather.w*(1.-glass)*(1.-snowAmt*.85);
    lit*=1.-.20*wetAmt*(.35+.65*upFace);
    // General wet sheen: tighter, stronger sun/lamp specular.
    lit+=glints*wetAmt*.55+solar*specular*wetAmt*.18;
    if(upFace>.01){
      // Rain splash: two expanding rings per world-space cell at
      // different phases (one ring per cell reads as a pattern), a
      // brief crown dot at impact, ring speed and strength following
      // rain intensity. Shared by puddles (strong) and merely wet
      // ground (faint), near field only.
      float splash=0.;
      if(weather.x>.02&&dist<75.){
        vec2 cellP=page*1.7;
        vec2 cell=floor(cellP);
        vec2 cellF=fract(cellP)-.5;
        float h=fract(sin(dot(cell,vec2(12.9898,78.233)))*43758.5453);
        float rate=(.8+1.5*weather.x)*(.7+.6*h);
        float ph1=fract(time*rate+h*7.);
        float ph2=fract(time*rate*.83+h*13.7+.47);
        float ring1=1.-smoothstep(.012,.055,abs(length(cellF)-ph1*.44));
        float ring2=1.-smoothstep(.012,.05,abs(length(cellF-vec2(.23,-.18))-ph2*.4));
        float crown=(1.-smoothstep(0.,.09,length(cellF)))
          *(1.-smoothstep(.05,.3,ph1));
        splash=(ring1*(1.-ph1)+ring2*(1.-ph2)*.7+crown*.8)
          *weather.x*(1.-smoothstep(38.,75.,dist));
      }
      float poolNoise=b.r*.55+s.g*.45+(w.r-.5)*.35;
      float puddle=smoothstep(.58,.78,poolNoise+.22*weather.w)*upFace
        *smoothstep(.08,.45,weather.w)*(1.-smoothstep(90.,260.,dist))
        *(1.-snowAmt*.9);
      // Splashes on wet-but-not-puddled ground: a faint brightening
      // where drops land, so rain visibly strikes the street.
      lit+=vec3(.55,.62,.72)*splash*.055*wetAmt*upFace*(1.-puddle);
      if(puddle>.003){
        vec3 refl=reflect(-eye,vec3(0.,1.,0.));
        float grazing=pow(1.-clamp(eye.y,0.,1.),2.);
        vec3 skyRefl=mix(vec3(.10,.14,.26),vec3(.45,.58,.74),smoothstep(-.2,.7,day.x));
        skyRefl=mix(skyRefl,vec3(.85,.45,.24),
          pow(max(0.,dot(normalize(vec3(refl.x,0.,refl.z)),normalize(vec3(sun.x,0.,sun.z))+.0001)),3.)
          *(1.-smoothstep(0.,.45,abs(day.x))));
        skyRefl=mix(skyRefl,vec3(.05,.08,.18),night*.75);
        float sunGlint=pow(max(0.,dot(refl,sun)),240.)*bright*2.2
          +pow(max(0.,dot(refl,sun)),24.)*bright*.35;
        // Puddle surface also mirrors the lightning flash.
        vec3 pool=skyRefl*(.35+.65*grazing)+sunGlint*vec3(1.,.72,.45)
          +lampPool*1.6+splash*.17+vec3(.45,.52,.78)*storm.z*grazing;
        if(extra.w>.001){
          // Wet-street mirror (optics guidance: reflected weight
          // rises at grazing angles, ripples bend the image):
          // reflected tower silhouettes and lamp streaks,
          // wobbled by the splash rings.
          float az=atan(refl.x,refl.z);
          float towerStep=floor(az*9.+floor(p.x*.02));
          float towerH=.12+.3*fract(sin(towerStep*12.9898)*43758.5453);
          float silhouette=1.-smoothstep(towerH-.02,towerH+.02,eye.y);
          pool=mix(pool,pool*.45+vec3(.05,.06,.10),silhouette*.55*grazing);
          float streak=pow(max(0.,sin(az*36.+splash*6.)),18.);
          pool+=vec3(1.,.7,.42)*streak*(.10+.5*night)*grazing;
          if(planarAmt>.001){
            vec2 suv=gl_FragCoord.xy/max(viewport,vec2(1.));
            vec3 planar=texture2D(planarTex,vec2(suv.x,1.-suv.y)).rgb;
            pool=mix(pool,planar*1.3,planarAmt*.7*grazing);
          }
        }
        lit=mix(lit,pool,clamp(puddle*(.30+.62*grazing),0.,.88));
      }
    }
  }
  // Settled snow, both styles (fuller in Real): blue in shade, warm
  // white in sun, lit by lamps, with sparse sun sparkle up close.
  if(snowAmt>.01){
    float dayF=.30+.70*smoothstep(-.2,.7,day.x);
    vec3 snowCol=mix(vec3(.52,.62,.88),vec3(.92,.93,.97),
      clamp(bright*facing*1.6,0.,1.));
    snowCol*=dayF*(.30+.55*openSky+.45*bright*facing);
    snowCol+=lampPool*.55;
    if(dist<70.&&bright>.05){
      vec2 sparkCell=floor(page*16.);
      float sh=fract(sin(dot(sparkCell,vec2(12.9898,78.233)))*43758.5453);
      snowCol+=vec3(1.,.95,.88)*step(.996,sh)*specular*bright*2.4
        *(1.-smoothstep(30.,70.,dist));
    }
    lit=mix(lit,snowCol,snowAmt*mix(.62,.88,real));
  }
  // Lightning on surfaces: sky-facing planes catch the flash, walls
  // much less, in blue-white. Not a flat lift of the base colour.
  if(storm.z>.003){
    lit+=vec3(.62,.70,.95)*storm.z*(.10+.55*openSky*openSky)
      *mix(.45,1.,real)*(.35+.65*clamp(gray(base)*1.6,0.,1.));
  }
  vec3 raw = base*(vec3(.52,.51,.53)*(.6+.64*openSky)+bright*facing*vec3(.85,.76,.65))+.012+glints*.57;
  lit=mix(raw,lit,P);
  lit*=grip;
  lit=mix(lit,base*max(1.,glow),clamp(glow,0.,1.));
  /* finish */
  // A cool shadow on the masonry picks up the same copper as the
  // high windows on the opposite side of the avenue.
  vec3 rooftops=air(max(lit,vec3(.002)),p);
  float neighborhood=P*smoothstep(112.,313.,cameraPosition.y)*smoothstep(286.,732.,dist);
  // Only from high up, and far off.
  vec3 result=rooftops;
  if(neighborhood>0.){
    float shadeLift=1.-smoothstep(86.,206.,p.y);
    float blueShift=neighborhood*shadeLift*(smoothstep(-292.,-138.,p.z));
    float warmth=smoothstep(.26,.79,.38+(vTint.r-vTint.b)*1.41+dot(n,sun)*.28);
    vec3 burnt=mix(vec3(.062,.039,.082),vec3(.321,.066,.024),warmth);
    vec3 tone=rooftops*mix(vec3(.82,.645,.71),vec3(.79,.574,.664),warmth);
    tone+=burnt*(1.-night)*(.06+.29*max(0.,n.y)+.27*warmth);
    result=mix(rooftops,tone,.15*blueShift*(1.-night));
    float story=smoothstep(54.,161.,p.y);
    float rake=smoothstep(.216,.927,dot(n,sun));
    result+=neighborhood*(1.-night)*rake*story*vec3(.125,.027,.014);
    result+=neighborhood*night*vec3(.003,.004,.014);
  }
  // Weather height fog, over the aerial haze: density matches
  // fogParams().washDensity in atmosphere.js and the colour is the
  // sky horizon colour (same palette as sky.js), so towers dissolve
  // into the sky they stand against. Fog pools low: the layer thins
  // with the mean height of the sight line, so rooftops poke out of
  // it and streets sink into it. Forward scattering brightens/warms
  // the fog looking sunward; lit windows pierce it a little.
  if(weather.z>.06||weather.x>.03||weather.y>.03){
    float dens=pow(clamp(weather.z,0.,1.),1.6)*.0052
      +weather.x*.00045+weather.y*.0013;
    float avgH=max((p.y+cameraPosition.y)*.5,0.);
    float layer=mix(.32,1.,exp(-avgH/110.));
    float groundPool=.6+.4*exp(-max(p.y,0.)/38.);
    float fogF=1.-exp(-dist*dens*layer*groundPool);
    fogF*=mix(.55,1.,real)*(1.-.35*clamp(glow,0.,1.));
    if(fogF>.003){
      float fDay=smoothstep(-.04,.38,day.x);
      float fNight=1.-smoothstep(-.28,-.05,day.x);
      vec3 fogCol=mix(vec3(.98,.52,.28),vec3(.74,.82,.90),fDay);
      fogCol=mix(fogCol,vec3(.05,.08,.17),fNight);
      float grey=dot(fogCol,vec3(.30,.55,.15));
      fogCol=mix(fogCol,vec3(grey),clamp(.22*storm.y+.55*weather.z,0.,1.));
      fogCol*=1.-.30*storm.y*(1.-.5*weather.z)*smoothstep(-.15,.3,day.x);
      vec3 white=vec3(.30,.33,.40)+vec3(.52,.53,.52)*smoothstep(-.1,.5,day.x);
      fogCol=mix(fogCol,white,clamp(weather.y,0.,1.)*.45);
      vec2 viewAz=(-eye.xz)*inversesqrt(dot(eye.xz,eye.xz)+.0001);
      vec2 sunAz=sun.xz*inversesqrt(dot(sun.xz,sun.xz)+.0001);
      float fwd=max(0.,dot(viewAz,sunAz));
      float duskAmt=1.-smoothstep(.02,.42,abs(day.x+.03));
      fogCol+=vec3(.34,.16,.05)*pow(fwd,3.)*duskAmt*(1.-storm.y*.65);
      fogCol+=vec3(.10,.11,.12)*pow(fwd,2.)*fDay*(1.-storm.y*.7);
      fogCol=mix(fogCol,vec3(.72,.80,1.),clamp(storm.z,0.,1.)*.55);
      result=mix(result,fogCol,clamp(fogF,0.,.96));
    }
  }
  gl_FragColor=vec4(result,alpha);
}

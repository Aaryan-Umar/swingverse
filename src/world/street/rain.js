// Alpha stores water depth, not coverage. These broken edges and streaks are
// drawn once onto the same page as the road paint. No separate decal pass.
export function runoff(c,r,width,length,junction) {
  c.save()
  c.globalCompositeOperation='destination-out'
  function pool(x,z,w,d,level) {
    c.save()
    c.translate(x,z)
    c.rotate((r()-.5)*.42)
    c.fillStyle='rgba(0,0,0,'+level+')'
    // A streak along the gutter with a little rivulet at each end.
    c.beginPath()
    const steps=20
    for(const side of [-1,1]) {
      let lip=1
      for(let i=0;i<=steps;i++){
        const t=(i/steps-.5)*2
        lip=lip*.48+.25+r()*.48
        c.lineTo(side*w*lip*(1-t*t),side*d*t)
      }
    }
    c.closePath()
    c.fill()
    for(let i=0;i<16;i++) {
      const u=(r()-.5)*2
      c.fillStyle='rgba(0,0,0,'+level*(.33+.52*r())+')'
      c.fillRect(w*u,d*(r()-.53)*2,.025+.099*r(),d*(1.1-Math.abs(u))*(.11+.35*r()))
    }
    c.restore()
  }
  if(!junction){
    for(const side of [-1,1]){
      const x=side*(width/2-.49)
      for(let i=0;i<6;i++) pool(x,1+r()*(length-2),.33+.49*r(),.5+r()*2.85,.41+.27*r())
      pool(side*(width/2-2.4-r()),4.7+2.3*r(),1.12,.56,.64)
    }
  }
  const count=junction?9:13
  for(let i=0;i<count;i++){
    const u=(width-2)*(r()-.5),v=1.4+r()*(length-3)
    const w=.38+r()*.71,d=.48+r()*2.1
    pool(u,v,w,d,.37+.33*r())
    pool(u+w*.62,v+d*.5,w*.51,d*.71,.23+.32*r())
  }
  c.restore()
}

// A wet road catches the color above it. Project the low facades to give the
// glints perspective as the camera crosses the avenue. Narrow, broken marks
// suggest the lit windows without requiring a second rendering of the city.
export const roadGlaze = /* glsl */`
  alpha=coverage;
  float grit=(w.r-.5)*.34+(b.a-.5)*.38+(s.b-.5)*.44;
  // The sheet's alpha is standing water, painted for the old city's
  // permanent wet dusk. In Real the road is only as wet as the weather
  // has made it (weather.w accumulated wetness, weather.x live rain):
  // a dry clear day used to keep the full slick mirror, which washed
  // the markings out and turned the avenue pale lavender. Comic keeps
  // the painted wet look exactly as before.
  float wetAmt=mix(1.,clamp(weather.w*1.2+weather.x*.4,0.,1.),real);
  float wet=mix(.05,clamp(1.-mark.a+grit,0.,1.),wetAmt);
  float slick=smoothstep(.32,.62,wet);
  // Painted markings stay readable: they take far less of the mirror
  // than bare asphalt, and dry asphalt darkens away from them.
  float paintMask=smoothstep(.42,.72,gray(mark.rgb));
  float shade=1.-.76*bright;
  float stroke=smoothstep(.31,.68,w.b*.74+b.g*.26);
  vec3 ray=reflect(-eye,N);
  vec2 grid=vec2(mod(p.x+70.,82.)-41.,mod(p.z+2.,74.)-37.);
  if(p.z<-80.) grid.y=p.z+120.;
  else if(p.z<0.) grid.y=p.z+42.;
  vec2 curb=vec2(13.,abs(p.z+42.)<36.?13.:10.);
  vec2 travel=(curb-sign(ray.xz)*grid)/max(abs(ray.xz),vec2(.001));
  float span=abs(grid.x)<13. ? travel.x : 0.;
  if(abs(grid.y)<curb.y) span=max(span,travel.y);
  vec3 projected=p+ray*min(span,200.);
  vec2 facade=vec2(travel.x==span?projected.z:projected.x,projected.y+19.);
  vec2 dash=facade*vec2(.39,.28)+vec2(.25,.04)+grit*.13;
  vec2 pane=abs(fract(dash)-.5);
  float rail=1.-smoothstep(.215,.33,pane.y);
  float lights=rail*(1.-smoothstep(.265,.43,pane.x));
  float card=fract(dot(floor(dash),vec2(.793,.347)));
  float trim=smoothstep(.66,.84,card)*lights;
  float up=smoothstep(7.,47.,facade.y);
  float west=pow(max(0.,dot(ray,sun)),4.);
  vec3 sky=mix(vec3(.24,.39,.58)+vec3(.79,.16,.036)*west,
               vec3(.09,.18,.36)+vec3(.12,.045,.069)*west,night);
  // In Real the road mirrors the sky that is actually up there: pale
  // blue at noon, warm only sunward at dusk, near-black at night.
  vec3 realSky=mix(vec3(.30,.34,.44)+vec3(.62,.26,.08)*west,
                   vec3(.55,.65,.78)+vec3(.10,.08,.02)*west,
                   smoothstep(-.02,.5,day.x));
  realSky=mix(realSky,vec3(.05,.07,.13)+vec3(.05,.03,.01)*west,
              1.-smoothstep(-.28,-.05,day.x));
  sky=mix(sky,realSky,real);
  vec3 wall=mix(vec3(.135,.129,.217),vec3(.074,.084,.146),night);
  wall+=mix(vec3(.069,.08,.105),vec3(.159,.055,.036),card)*lights;
  wall+=mix(vec3(.24,.78,.88),vec3(1.,.51,.27),step(.31,fract(card*4.)))*trim;
  vec3 reflected=mix(wall,sky,up);
  float varnish=mix(.31,.68,slick)*(.4+.6*edge)*(.63+.55*stroke);
  float shine=(.14*wet+.9*slick)*(.67+.33*shade);
  shine*=1.-.6*paintMask*real;
  float hot=pow(max(0.,dot(ray,sun)),126.)*bright;
  vec3 dry=lit*mix(1.,.80+.20*paintMask,real*(1.-wetAmt));
  vec3 cover=dry*(1.-.12*wet)+shade*vec3(.013,.019,-.026);
  cover=mix(cover,reflected,clamp(shine*varnish,0.,.85));
  cover+=hot*(.19+wet)*vec3(.97,.5,.23)*(.37+.63*stroke);
  // Fine aggregate sparkle at kerb distance, gone by the next block.
  float agg=fract(sin(dot(floor(p.xz*13.),vec2(12.9898,78.233)))*43758.5453);
  cover*=1.+real*(agg-.5)*.10*(1.-smoothstep(18.,70.,dist));
  // Tar-snake crack sealant, in world space so it breaks the road
  // sheet's tile repetition instead of repeating with it: a glossy
  // black wander about 11 cm wide in just under half the 18 m cells
  // (about a quarter of one percent of the roadway), along either
  // street axis, tapering out at the cell ends. Real only, faded
  // before it can alias, and kept off the paint so markings stay
  // readable. In the existing finish: no geometry, draw or texture.
  if(real>.001 && dist<120.){
    vec2 snakeCell=floor(p.xz/18.);
    float snakeHash=fract(sin(dot(snakeCell,vec2(12.9898,78.233)))*43758.5453);
    if(snakeHash>.55){
      vec2 snakeLocal=mod(p.xz,18.);
      vec2 snakeAt=snakeHash>.775 ? snakeLocal.yx : snakeLocal;
      float snakeCentre=9.+3.2*sin(snakeAt.y*.45+snakeHash*43.)
        +1.1*sin(snakeAt.y*1.13+snakeHash*17.);
      float snakeFw=fwidth(snakeAt.x)+.015;
      float tarSnake=(1.-smoothstep(.055,.055+snakeFw,abs(snakeAt.x-snakeCentre)))
        *smoothstep(0.,2.5,snakeAt.y)*(1.-smoothstep(15.5,18.,snakeAt.y));
      float snakeFade=real*(1.-smoothstep(45.,120.,dist))*(1.-paintMask*.85);
      cover=mix(cover,cover*vec3(.40,.42,.47),tarSnake*snakeFade*.82);
    }
  }
  lit=mix(lit,cover,P);
  // At tower height the road is only a few pixels wide. Keep a moving
  // pair of brush marks for the headlights and tail lights as the last
  // physical cars vanish into the atmospheric wash below.
  if(cameraPosition.y>90. && dist>282.) {
    bool avenue=abs(grid.x)<9.;
    float across=avenue ? grid.x : grid.y;
    float way=sign(across)*(avenue ? -1. : 1.);
    float lane=avenue ? (abs(across)<3.12 ? 1.58 : 4.66) : 1.82;
    float block=avenue ? floor((p.x+70.)/82.) : floor((p.z+2.)/74.);
    float seed=fract(block*.38193+way*.341+lane*.571);
    float pace=5.9+seed*2.16;
    float stepSize=27.+seed*18.;
    float path=((avenue?p.z:p.x)*way-time*pace)/stepSize+seed*17.;
    float id=fract(floor(path)*.39957+seed*17.);
    float weight=fract(id*13.91+floor(path)*.248);
    float along=(fract(path)-.5+.44*(id-.5))*stepSize;
    float beam=2.1+2.03*step(.907,weight);
    float dab=abs(abs(across)-lane);
    float column=1.-smoothstep(.49,1.47,dab);
    float tint=smoothstep(90.,277.,cameraPosition.y)*smoothstep(282.,369.,dist);
    tint*=1.-smoothstep(1120.,1620.,dist);
    float light=tint*column*smoothstep(.21,.63,weight);
    float dash=1.-smoothstep(beam-.56,beam+.91,abs(along));
    vec3 lamp=mix(vec3(1.,.72,.39),vec3(.55,.83,1.),step(.71,id));
    vec2 pair=1.-smoothstep(vec2(.27),vec2(1.75),abs(along+vec2(-beam,beam)));
    lit=mix(lit,vec3(.248,.244,.321),dash*light*.64);
    lit+=light*(.55+.37*night)*(lamp*pair.x+vec3(1.,.13,.08)*pair.y);
  }
`

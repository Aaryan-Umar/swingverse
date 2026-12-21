// Peter Parker's face, inked the same way as Rook's (see ../features.js):
// a generic comic young-adult face, no actor's likeness -- straightish
// brown brows that lift and knit with the same expression uniforms as
// the others, round brown eyes, a friendly mouth that rests near a
// smile, and a light dusting of freckles over the nose and cheeks.
export const portrait=/* glsl */`
float lineAA(float dist,float radius,float aa){
  return ss(radius+aa,radius-aa,abs(dist))*sat(radius/aa*1.4);
}
float spot(vec2 p,vec2 centre,vec2 size){
  return ss(1.,.18,length((p-centre)/size));
}
float flick(vec2 p,vec2 a,vec2 b,float w,float aa){
  vec2 ab=b-a;
  float u=sat(dot(p-a,ab)/dot(ab,ab));
  return lineAA(length(p-a-ab*u),w*(1.-.85*u),aa);
}
vec3 portrait(vec3 c,vec2 p,float lamp,float sky){
  float x=abs(p.x), y=p.y, s=sign(p.x);
  float expression=.65*look.w+.12*sin(time*.83)-.51*ss(1.56,3.1,motion.w);
  float ease=recognition.x*(s<0.?1.:.72);
  float smile=recognition.y*(s<0.?1.:.55);
  float setBrow=recognition.z;
  vec2 a=vec2(x,y);
  float aa=clamp(.45*max(fwidth(p.x),fwidth(p.y)),.075,5.);
  float light=sat(lamp*1.15+.12*sky+(1.-paint)*.7);
  c=mix(c,c*vec3(1.3,1.05,.6)+vec3(.045,.014,-.012),paint*.94);
  vec3 ink=vec3(.13,.07,.045);
  vec3 blush=vec3(.11,.02,.008);
  vec3 sunFleck=vec3(1.,.72,.5)*(.48+.53*light)*(1.-.55*night);
  vec3 coldFleck=vec3(.34,.32,.42)*(.3+.26*sky)*(1.-.24*night);
  c*=1.-.24*ss(1640.,1687.,y);
  c+=.34*blush*spot(a,vec2(42.,1584.),vec2(32.,18.));
  c+=.26*smile*blush*spot(a,vec2(34.,1594.),vec2(19.,11.));
  c+=.22*blush*spot(a,vec2(9.,1580.),vec2(18.,12.));
  c+=.16*coldFleck*spot(a,vec2(39.,1598.),vec2(19.,7.));
  c+=.2*coldFleck*spot(a,vec2(6.,1528.),vec2(19.,8.));
  c*=1.-.2*spot(a,vec2(26.,1619.),vec2(27.,18.));
  c*=1.-.24*spot(a,vec2(6.,1536.),vec2(20.,6.));
  // Freckles: a soft dusting across the bridge and cheekbones.
  float freckle=spot(a,vec2(7.,1589.),vec2(2.2,1.6))+spot(a,vec2(14.,1585.),vec2(2.6,1.8))
    +spot(a,vec2(21.,1588.),vec2(2.2,1.6))+spot(a,vec2(29.,1583.),vec2(2.8,1.9))
    +spot(a,vec2(37.,1587.),vec2(2.3,1.7))+spot(a,vec2(11.,1593.),vec2(1.9,1.4))
    +spot(a,vec2(25.,1592.),vec2(2.,1.5))+spot(a,vec2(44.,1582.),vec2(2.4,1.7));
  c=mix(c,vec3(.46,.28,.16),.2*sat(freckle)*(.55+.45*light));

  // Arched brows, expressive: they lift with ease and recognition, knit
  // down and in with effort (look.w) and a set jaw (recognition.z).
  if(y>1591.&&y<1662.){
    float blink=look.z;
    float q=sat((x-11.)/37.);
    float arch=4.*q*(1.-q);
    float tilt=look.w*(s<0.?3.6:6.2)+s*1.2-1.4*blink;
    tilt+=3.1*ease-2.1*setBrow+1.2*smile;
    float by=y-1631.5-tilt*(1.-.62*q);
    float eyebrow=2.2*q-1.6*q*q+1.3*arch-16.*max(0.,(x-50.)/40.);
    eyebrow-=.9*ease*arch;
    float weight=(3.7-1.4*q)*ss(-.018,.081,(x-8.)/40.)*ss(56.,39.,x);
    weight+=.28*ss(33.,13.,x)*ss(8.,16.,x);
    float brow=lineAA(by-eyebrow,weight,aa)*ss(9.-aa,9.+aa,x)*ss(54.+aa,53.,x);
    float loose=flick(vec2(x,by),vec2(31.,8.6),vec2(44.,5.8),.5,aa);
    loose=max(loose,flick(vec2(x,by),vec2(10.5,2.4),vec2(9.5,5.8),.7,aa));
    loose=max(loose,flick(vec2(x,by),vec2(14.5,1.8),vec2(13.,6.4),.62,aa));
    c=mix(c,ink,max(brow,loose)*(.96-.09*light));
    // Folded upper lid and lashes over a rounder, opener eye than Tam's.
    float baseline=1611.2+4.4*q+s*.25;
    float aperture=1.-blink;
    float lid=baseline+arch*(8.2+.7*q+1.8*look.y+s*.2+.8*expression)+.55*sin(q*3.141593)*cos(6.28318*q);
    float lower=baseline-arch*(4.1+2.1*q-.55*look.y-.7*expression);
    lid-=arch*(.45*ease+.4*setBrow);
    lower+=arch*(.95*ease+.7*smile)*(.7+.6*q);
    float shut=baseline-arch*3.9;
    float top=mix(shut,lid,aperture), bottom=mix(shut,lower,aperture);
    float start=ss(11.-aa,11.+aa,x), end=ss(48.6+aa,48.6-aa,x);
    float opening=start*end*ss(bottom-aa,bottom+aa,y)*ss(top+aa,top-aa,y)*ss(.0,.19,aperture);
    float fold=top+1.3+arch*(1.7+2.6*blink);
    c=mix(c,ink,.42*lineAA(y-fold,.6,aa)*ss(.04,.23,q)*ss(1.,.63,q));
    c=mix(c,vec3(.58,.3,.24)+sunFleck*.2,
      .34*lineAA(y-fold+1.4,.84,aa)*ss(.12,.32,q)*ss(.95,.48,q));

    float irisX=s*29.+look.x*7.15;
    vec2 r=p-vec2(irisX,1614.6+4.75*look.y+s*.2);
    float dist=length(r*vec2(1.,.97));
    float pearly=ss(0.,5.,top-y)*ss(0.,.3,arch);
    vec3 white=mix(vec3(.26,.19,.16),vec3(.64,.59,.54),pearly);
    white+=vec3(.22,.21,.23)*light;
    // Warm brown iris, darker at the rim, amber toward the light.
    vec3 iris=mix(vec3(.16,.08,.03),vec3(.42,.24,.1),ss(-1.,-7.,r.y));
    iris+=vec3(.18,.1,.035)*ss(.0,1.,light);
    float amber=.5+.5*sin(atan(r.x,r.y)*33.+dist*.5);
    iris+=vec3(.07,.04,.012)*amber*ss(5.,7.,dist)*ss(0.,-6.,r.y);
    iris=mix(iris,ink,lineAA(dist-9.6,1.06,aa));
    float pupil=4.5+1.1*night;
    iris=mix(iris,ink,ss(pupil+aa,pupil-aa,dist));
    iris+=vec3(.05,.03,.012)*ss(2.,5.,r.y);
    vec3 eyeball=mix(white,iris,ss(10.3+aa,10.3-aa,dist));
    eyeball*=mix(vec3(1.),vec3(.68,.7,.9),night*paint);
    float glint=lineAA(length((r-vec2(3.45,3.12))*vec2(.84,1.31)),1.3,aa);
    glint=max(glint,lineAA(length(r-vec2(6.2,2.1)),.6,aa));
    eyeball+=mix(vec3(1.,.9,.72),vec3(.55,.7,.95),night)*glint*(.75+.38*light+.2*ease);
    eyeball+=.7*ease*sunFleck*flick(r,vec2(-4.7,-1.2),vec2(-3.,-2.8),.95,aa);
    eyeball+=flick(r,vec2(-5.9,-4.1),vec2(-3.8,-6.9),.73,aa)*sunFleck*.48;
    c=mix(c,eyeball,opening);
    c=mix(c,ink,.72*lineAA(y-bottom,.26+.39*q,aa)*start*end*aperture);
    c+=coldFleck*.2*flick(a,vec2(14.,1610.-2.*blink),vec2(17.,1608.4-1.8*blink),.67,aa);
    c=mix(c,ink,lineAA(y-top,.7+1.4*q,aa)*start*end);
    c=mix(c,ink,.55*flick(a,vec2(45.8,1614.6+s*.3),vec2(50.4,1615.8+s*.3),1.05,aa));
    c=mix(c,ink,.45*lineAA(y-bottom+3.,.41,aa)*ss(.3,.6,q)*ss(1.,.69,q));
    c=mix(c,ink,.43*flick(a,vec2(45.6,1614.8+s*.31),vec2(51.4,1616.3+s*.32),.78,aa));
    c+=coldFleck*.45*lineAA(y-bottom+1.3,.72,aa)*ss(.05,.31,q)*ss(.68,.4,q);
  }

  // A slimmer nose: soft ridge, small wing, quiet nostril.
  float ridge=5.6+3.4*sq((y-1595.)*.05)+1.5*ss(1608.,1624.,y);
  c=mix(c,ink,.46*lineAA(x-ridge,.36,aa)*ss(1588.,1603.,y)*ss(1625.,1616.,y));
  c+=coldFleck*.3*spot(p,vec2(-3.,1595.),vec2(5.,25.));
  c+=sunFleck*.3*spot(p,vec2(1.8,1585.),vec2(6.5,4.5));
  c+=coldFleck*.34*flick(p,vec2(-4.,1587.),vec2(-4.,1590.),.72,aa);
  float wing=length((a-vec2(10.6,1580.2))*vec2(1.,.81));
  c=mix(c,ink,.56*lineAA(wing-5.8,.43,aa)*ss(9.,16.,x)*ss(1588.,1582.,y));
  float nostril=1575.4+.3*(x-9.5)-.037*sq(x-9.5);
  c=mix(c,ink,.62*lineAA(y-nostril,.95,aa)*ss(4.,8.6,x)*ss(13.8,10.,x));
  c*=1.-.33*spot(a,vec2(4.,1575.),vec2(14.,7.));

  // A friendly mouth: corners already lifted at rest, opening into a
  // grin with recognition, tightening only under real effort.
  float mouthW=26.4+.8*expression+1.2*smile;
  float b=x/mouthW;
  float lift=(s<0. ? 1.7+expression*1.5 : 1.3+expression*1.1);
  lift+=3.4*smile-.5*setBrow;
  float seam=1549.8+(1.5+lift)*b*b+.55*ss(.09,.49,b)-1.1*ss(.29,.79,b);
  float part=ss(.77,.03,b)*(.9-.9*expression)*(1.-.5*recognition.y-.12*setBrow);
  float high=seam+(.8+.22*ss(.0,.27,b))*5.4*ss(1.09,.23,b);
  float low=seam-(7.6+part)*(1.-b*b);
  vec3 red=mix(c,vec3(.36,.11,.11),.34)+lamp*vec3(.19,.06,.05);
  vec3 rose=mix(c,vec3(.66,.31,.28)*mix(vec3(1.),vec3(.8,.78,.95),night),.28)+lamp*vec3(.21,.11,.025);
  c=mix(c,red,ss(high+aa,high-aa,y)*ss(seam-aa,seam+aa,y)*ss(1.04,.97,b));
  c=mix(c,rose,ss(low-aa-.85,low+aa+.45,y)*ss(seam+aa,seam-aa,y)*ss(1.04,.96,b));
  c=mix(c,ink,.9*lineAA(y-seam,.42+.4*b+part,aa)*ss(1.095,.92,b));
  c=mix(c,ink,.5*flick(a,vec2(mouthW-2.,1551.4+lift),vec2(mouthW+2.2,1550.4+lift),.82,aa));
  c=mix(c,ink,.42*smile*flick(a,vec2(mouthW+.9,1551.9+lift),vec2(mouthW+3.3,1553.6+lift),.66,aa));
  c+=vec3(.45,.33,.3)*lineAA(y-seam+.13,.4*part,aa)*ss(13.,3.,abs(p.x-4.));
  c+=sunFleck*.27*flick(p,vec2(1.,1545.2),vec2(11.,1545.6),.68,aa);
  c=mix(c,ink,.4*flick(a,vec2(4.,1540.2),vec2(13.,1542.2),.46,aa));
  c+=coldFleck*.22*spot(p,vec2(-3.5,1543.2),vec2(10.,2.7));
  return c;
}
`

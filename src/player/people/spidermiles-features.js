// Spidermiles' mask, painted in anatomical space like the other faces:
// black textured cloth, very large white lenses and a red lens trim. The
// lenses use the same blink/expression uniforms as the other people, so
// they close, narrow at speed and widen with recognition.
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
  float x=abs(p.x), y=p.y;
  float aa=clamp(.45*max(fwidth(p.x),fwidth(p.y)),.075,5.);
  float light=sat(lamp*1.15+.12*sky+(1.-paint)*.7);

  // The mask itself: near-black cloth with a fine woven dot, faint web
  // seams running over the crown and cheeks, and a soft sheen at the brow.
  vec3 cloth=mix(vec3(.012,.012,.018),vec3(.045,.045,.06),light);
  float weave=.5+.5*sin(p.x*2.7)*sin(y*2.7);
  cloth*= .82+.28*weave;
  float seam=min(abs(sin((x*.055)+(y-1510.)*.012)),abs(sin((x*.055)-(y-1510.)*.012)));
  cloth+=vec3(.10,.012,.018)*ss(.16,.02,seam)*.35;
  cloth+=vec3(.05,.055,.07)*spot(vec2(x,y),vec2(28.,1662.),vec2(52.,34.));
  c=cloth;

  // One huge teardrop lens a side. Blink (look.z) closes it to a slit,
  // effort/speed (look.w, motion.w) narrows it, recognition opens it.
  float blink=sat(look.z);
  float narrow=sat(.45*look.w+.55*ss(1.4,3.2,motion.w));
  float open=(1.-.92*blink)*(1.-.38*narrow*(1.+.55*expressiveLenses))+.10*recognition.y*(1.+.8*expressiveLenses);
  vec2 centre=vec2(35.+look.x*(2.2+2.4*expressiveLenses),1619.+look.y*(2.5+2.2*expressiveLenses));
  vec2 q=vec2(x-centre.x,y-centre.y);
  float tilt=-.16;
  q=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*q;
  // Taper toward the pointed inner-bottom tip of the reference mask.
  float taper=1.+.34*ss(8.,-52.,q.y)+.16*ss(20.,54.,q.y);
  float d=length(vec2(q.x*taper/27.5,q.y/(52.*max(.08,open))))-1.;
  float trim=ss(.16,.035,d)*ss(-.055,-.16,d);
  float lens=ss(.015,-.035,d);

  vec3 red=mix(vec3(.42,.015,.045),vec3(.95,.05,.12),.35+.65*light);
  vec3 white=mix(vec3(.72,.82,.94),vec3(1.02,1.0,.98),sat(.35+.65*light));
  white+=vec3(.10,.05,.12)*spot(q,vec2(-8.,18.),vec2(20.,30.));
  white+=vec3(.16,.20,.24)*flick(q,vec2(-16.,34.),vec2(10.,-22.),4.5,aa);
  white*= .88+.18*ss(-48.,48.,q.y);
  c=mix(c,red,trim);
  c=mix(c,white,lens);

  // A barely-there mouth seam and chin shadow under the cloth.
  c*=1.-.35*lineAA(y-1549.,.8,aa)*ss(24.,8.,x);
  c*=1.-.22*spot(vec2(x,y),vec2(8.,1528.),vec2(24.,18.));
  return c;
}
`

// Spliced into finish.frag, which declares world/invProj/film/actorMask.
uniform sampler2D rain,strokeSheet;
uniform float time;
uniform bool rainy;
uniform vec4 footprints[2];

// Reflect only the two roof levels that still have standing water. Grow
// the steps with distance, then fold the reflected image up into small
// directional strokes. Where the ray escapes the screen use the sky.
vec2 projectDrop(vec3 q,vec2 scale){
  return vec2(.5)-q.xy*scale/q.z;
}
vec3 poolRay(vec3 q,vec3 dir,vec3 env,float jitter){
  vec2 scale=.5/vec2(invProj[0].x,invProj[1].y);
  float before=.023;
  float travel=.167+jitter*.082;
  #ifdef SHORT_TRACE
    for(int i=0;i<9;++i){
  #else
    for(int i=0;i<18;++i){
  #endif
      vec3 w=q+dir*travel;
      vec2 p=projectDrop(w,scale);
      vec2 away=abs(p-.5);
      if(w.z>=-.1||max(away.x,away.y)>.498)break;
      float gap=-w.z-meters(p);
      if(gap>.041){
        float lo=before,hi=travel;
        for(int l=0;l<4;l++){
          float span=(hi+lo)*.5;
          vec3 candidate=q+dir*span;
          float above=-candidate.z-meters(projectDrop(candidate,scale));
          if(above>.014)hi=span;
          else lo=span;
        }
        w=q+dir*hi;
        p=projectDrop(w,scale);
        float error=-w.z-meters(p);
        float edge=1.-smoothstep(.39,.48,max(away.x,away.y));
        float distance=1.-smoothstep(.05+.027*hi,.275+.18*hi,error);
        if(distance>.01)return mix(env,texture2D(film,p).rgb,min(1.,edge*distance));
      }
      before=travel;
      #ifdef SHORT_TRACE
        travel=travel*1.88+.096;
      #else
        travel=travel*1.385+.064;
      #endif
    }
  return env;
}
vec3 wetPaper(vec3 color,vec2 p,float z){
  vec3 q=(invProj*vec4(p*2.-1.,0.,1.)).xyz*z;
  vec3 wp=(world*vec4(q,1.)).xyz;
  bool annex=(wp.x>22. && wp.x<40.);
  bool studio=(abs(wp.x)<16.&&(wp.z>2.||wp.z< -9.));
  if(abs(wp.y+(annex?2.55:0.))>.024||(!annex&&!studio)||wp.z< -29.||wp.z>25.||actorMask>.03)return color;
  vec2 site=wp.xz;
  vec4 bristle=textureLod(strokeSheet,site*vec2(.234,1.088),.81);
  vec4 wet=textureLod(rain,(site+vec2(18.,31.))/60.+(bristle.rg-.5)*.0031,.21);
  vec4 rag=textureLod(strokeSheet,site*vec2(.1091,.1882),.53);
  float deposit=smoothstep(.446,.886,wet.x+(bristle.b-.5)*.63+(rag.g-.5)*.85);
  if(deposit<.014)return color;
  vec3 up=vec3(world[0].y,world[1].y,world[2].y);
  vec4 comb=textureLod(strokeSheet,site*vec2(.066,.976)+vec2(time*.013,-time*.034),.6);
  vec3 ray=reflect(normalize(q),up);
  float ripple=0.;
  for(int i=0;i<2;i++){
    vec4 step=footprints[i];
    float age=time-step.z;
    if(age>=0. && age<.77){
      float r=length(step.xy-site);
      float front=r-age*1.06;
      float ring=1.-smoothstep(.03,.188,abs(front));
      ripple+=ring*sin(front*58.+bristle.g)*step.w*(1.-smoothstep(.12,.77,age));
    }
  }
  ray.y+=.086*ripple;
  // Live rain rings on the standing water, expanding and fading in
  // world-space cells; only while it is actually raining here.
  float rainRing=0.;
  if(rainy){
    vec2 cellP=site*1.9;
    vec2 cell=floor(cellP);
    float h=hash(cell);
    float phase=fract(time*(.6+.55*h)+h*11.);
    float ring=1.-smoothstep(.015,.085,abs(length(fract(cellP)-.5)-phase*.44));
    rainRing=ring*(1.-phase);
    ray.xz+=(fract(cellP)-.5)*rainRing*.05;
  }
  ray.y+=(comb.b-.5)*.041+(bristle.r-.5)*.026;
  ray.x+=(comb.r-.5)*.011;
  float grazing=1.-max(.018,-dot(normalize(q),up));
  float sun=pow(max(0.,dot(normalize(ray),sunRay)),7.);
  vec3 painted=mix(vec3(.321,.432,.64),vec3(1.,.687,.553),sun);
  vec3 fallback=mix(painted,vec3(.096,.144,.292),night);
  vec3 sampleColor=poolRay(q,ray,fallback,bristle.r);
  float edge=smoothstep(.445,.65,wet.r)*(1.-smoothstep(.65,.811,wet.r));
  float weight=deposit*(.167+.409*grazing)*(1.-smoothstep(19.,35.,z));
  vec3 glint=sampleColor*vec3(.94,1.003,1.088)+.048*edge+.187*ripple+.14*rainRing;
  return mix(color,glint,weight);
}

// Integrate warm and cool air along the actual light path. Blue stores
// distance in the same units as the falloff, for a depth-aware resolve.
varying vec2 point;
uniform sampler2D depths;
uniform mat4 invProj,world;
uniform float nearZ,farZ;
uniform float night,real;
uniform sampler2D streetLight;
uniform highp sampler3D boroughLight;
#ifdef MOVING_LIGHT
uniform vec2 lightOrigin;
#endif
#ifdef OWN_PLAN
uniform vec2 planCentre,planScale;
#endif
layout(location=1) out vec4 lamp;
/* shadows */
vec3 bounce(vec3 p){
  vec2 a=p.xz-LIGHT_ORIGIN;
  vec2 pos=.5+(.1*a+.2125*clamp(a,-224.,224.))/vec2(304.,384.);
  float y=log(1.+max(0.,p.y+27.)/17.)*(8.25/29.);
  return texture(boroughLight,vec3(pos,y)).rgb;
}
float meters(vec2 p){
  float depth=texture2D(depths,p).r;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  return nearZ*farZ/(farZ*depth+nearZ*(1.-depth));
  #else
  return nearZ*farZ/(farZ*(1.-depth)+nearZ*depth);
  #endif
}
float horizon(vec2 p,float z,float r){
  float dz=z-meters(p);
  // Angle in the image plane. Don't let anything much more remote
  // than our search radius contribute at a silhouette.
  return dz*inversesqrt(r*r+dz*dz)*(1.-smoothstep(r*1.44,r*4.5,abs(dz)));
}
float dip(vec2 o,float z,float r) {
  return max(0.,horizon(point-o,z,r)+horizon(point+o,z,r)-.087);
}
float occlusion(float z,float j){
  if(z>161.)return 0.;
  vec2 aspect=vec2(1.)/vec2(invProj[0].x,invProj[1].y);
  float r=(.058+.019*z)*(.74+1.72*j);
  vec2 base=aspect*r*(.5/z);
  float strength=dip(base*vec2(.969,-.246),z,r)+dip(base*vec2(.246,.969),z,r);
  strength+=dip(base*vec2(1.35,.799),z,r*1.568)+dip(base*vec2(.799,-1.35),z,r*1.568);
  return min(1.,strength*.325)*(1.-smoothstep(73.,161.,z));
}
vec3 uplight(vec3 origin,vec3 v,float distanceM,float jitter){
  if(distanceM<19. || night<.002)return vec3(0.);
  // Track the coloured air just above the street and the deep pockets
  // above intersections. Never add light from behind the first surface.
  float stepM=min(distanceM,1760.)/float(LIGHT_SAMPLES);
  vec3 o=origin;
  vec3 light=vec3(0.);
  for(int i=0;i<LIGHT_SAMPLES;i++){
    float r=(float(i)+.31+.38*jitter)*stepM;
    vec3 p=o+v*r;
    float height=max(0.,p.y-17.);
    float fog=1./(1.+height*height*.000083);
    vec3 lum=texture2D(streetLight,PLAN(p.xz)).rgb;
    light+=lum*fog/(1.+.002*r);
  }
  // Coloured district pools are the comic painting's neon air; in
  // Real they stay as city glow but at a little over half strength,
  // so a rose/cyan district does not dye the whole canyon magenta.
  return light*stepM*.00157*night*smoothstep(19.,100.,distanceM)
    *mix(1.,.55,real);
}
void main(){
  float z=meters(point);
  vec3 ray=(invProj*vec4(point*2.-1.,0.,1.)).xyz;
  float reach=min(216.,z*length(ray));
  float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float density=1.-exp(-reach*.0142);
  float day=solar_shafts(world[3].xyz,mat3(world)*normalize(ray),reach,jitter);
  gl_FragColor=vec4(density*day,density*(1.-day),z/(z+66.),occlusion(z,jitter));
  // Light on the surface and the portion visible as it scatters along
  // the ray to it. The depth buffer stops both at the first opaque face.
  vec3 origin=world[3].xyz;
  vec3 v=mat3(world)*normalize(ray);
  float d=z*length(ray);
  vec3 reflected=vec3(0.);
  if(d<385.){
    reflected=bounce(origin+v*d)*(1.-smoothstep(165.,385.,d));
  }
  float stride=min(d,122.)/float(LIGHT_SAMPLES);
  vec3 walk=v*stride;
  vec3 q=origin+walk*jitter;
  vec3 vapor=vec3(0.);
  for(int i=0;i<LIGHT_SAMPLES;i++){
    vapor+=bounce(q);
    q+=walk;
  }
  lamp=vec4(min(vec3(1.),reflected+vapor*(stride*.017)+uplight(origin,v,d,jitter)),1.);
}

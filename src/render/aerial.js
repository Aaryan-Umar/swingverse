// Fog follows the light around the compass. Low Brooklyn streets keep their
// blue fill while the upper stories dissolve into the rose sky.
export const aerial = /* glsl */`
uniform vec2 mist;
vec3 air(vec3 rgb, vec3 worldPoint){
  vec3 rayB = worldPoint - cameraPosition;
  float reachB = length(rayB);
  rayB *= 1./max(.025,reachB);
  vec2 azB = rayB.xz*inversesqrt(dot(rayB.xz,rayB.xz)+.00001);
  float westB = dot(azB,normalize(sun.xz))*smoothstep(.025,.682,length(rayB.xz));
  float forwardB = clamp(westB*.5+.5,0.,1.);
  // The rose haze is a sunset effect: keyed to azimuth alone it kept
  // painting a pink wall toward the sun's compass point at noon
  // (Comic daytime especially). duskB is 1 at sunset, 0 by
  // mid-morning/midnight; a quarter of the warmth stays by day, and
  // the halo climbs with the true sun instead of sitting at y=.115.
  // sun.y is the elevation (day.x in wash/sky); this chunk is also
  // pasted into shaders that declare sun/night but not day.
  float duskB = 1.-smoothstep(.02,.42,abs(sun.y+.03));
  float sunsetB = pow(forwardB,4.)*mix(.25,1.,duskB);
  float haloB = pow(max(0.,dot(rayB,normalize(mix(vec3(sun.x,.115,sun.z),sun,smoothstep(.06,.50,sun.y))))),9.);
  float roofB = smoothstep(-21.,34.,min(worldPoint.y,(worldPoint.y+cameraPosition.y)*.5));
  float lowerB = 1.-smoothstep(-25.,5.,worldPoint.y);
  // A vertical drop through a canyon sees a thinner column of dusty
  // air than a horizontal view spanning the same distance.
  float deckB = smoothstep(24.,287.,cameraPosition.y);
  // Distance is painted as flats. Past the nearest rows every block is
  // one of a few tones, lit, roof or shade, and each row back is a
  // step flatter and a step deeper in the air than the row in front.
  // The step is taken on the map, so a tower is one flat from its foot
  // to its crown. A share of the lit windows stays as sparkle.
  float shelfB = 0.;
  if(mist.x>.001){
    float planB = length(worldPoint.xz-cameraPosition.xz);
    float rowB = log2(max(planB,1.)/mix(100.,190.,deckB))*1.5;
    float backB = floor(rowB);
    shelfB = clamp((backB+smoothstep(.78,1.,rowB-backB))*.2,0.,1.);
  }
  if(shelfB>.001){
    float topB = max(rgb.r,max(rgb.g,rgb.b));
    // A far row stands in the open light whatever shade the viewer is in.
    float lateB = mix(night,mist.y,shelfB);
    vec3 shadeFlatB = mix(vec3(.47,.37,.72),vec3(.07,.09,.235),lateB);
    vec3 litFlatB = vec3(1.02,.70,.52);
    #ifdef FACETS
      // The flat a block takes comes from which way its wall faces, not
      // from what is drawn on it, so a wall of windows is one tone.
      vec3 faceB = cross(dFdx(worldPoint),dFdy(worldPoint));
      faceB *= inversesqrt(dot(faceB,faceB)+1e-12);
      float levelB = smoothstep(.5,.8,abs(faceB.y));
      float sunnyB = smoothstep(.0,.28,dot(faceB,normalize(sun)))*(1.-lateB);
      vec3 roofFlatB = mix(shadeFlatB*.8,shadeFlatB*1.22+vec3(.1,.03,0.)*(1.-lateB),smoothstep(.2,.55,topB));
      vec3 flatB = mix(mix(shadeFlatB,litFlatB,sunnyB),roofFlatB,levelB);
    #else
      // Where the air is worked out at the corners of a shape there is
      // no wall to read, and the colour itself says lit or shade.
      vec3 flatB = mix(shadeFlatB,litFlatB,smoothstep(-.06,.2,rgb.r-rgb.b+.35*(topB-.7))*(1.-lateB));
    #endif
    vec3 cellB = floor(worldPoint*vec3(.17,.31,.17));
    float pickB = fract(sin(dot(cellB,vec3(12.9898,78.233,37.719)))*43758.5453);
    float sparkB = smoothstep(.95,1.4,topB)*step(pickB,mix(.34,1.,lateB));
    rgb = mix(rgb,flatB,mix(.9,.6,lateB)*mist.x*pow(shelfB,.7)*(1.-sparkB));
  }
  float towerB = deckB*(1.-smoothstep(1080.,2850.,reachB));
  float diveB = smoothstep(.13,.92,-rayB.y);
  float columnB = max(0.,reachB-4.5)*(1.-.475*smoothstep(.41,1.,-rayB.y));
  float distanceB = columnB*(1.-towerB*(.41+.24*diveB));
  float horizonB = smoothstep(42.,510.,reachB);
  float depthB=distanceB*(.00357+lowerB*.00228+sunsetB*.00104)/(1.+distanceB*.00129);
  float hazeB = 1.-exp(-depthB*(1.-.235*towerB));
  hazeB = 1.-(1.-hazeB)*(1.-.55*mist.x*shelfB*sqrt(shelfB));
  float acrossB=smoothstep(-.46,.64,rayB.x);
  vec3 eastB = mix(vec3(.286,.483,.628),vec3(.383,.36,.639),acrossB);
  vec3 glowB = mix(eastB,vec3(.72,.42,.496),sunsetB);
  glowB = mix(glowB, vec3(.877,.48,.546),sunsetB*roofB);
  glowB = mix(glowB,vec3(.54,.629,.825)+vec3(.42,.045,-.16)*sunsetB,horizonB*(.55+.42*roofB));
  glowB = mix(glowB, mix(vec3(.256,.4,.547),vec3(.407,.307,.524),acrossB),lowerB*.57);
  glowB += vec3(.202,.174,.133)*haloB*(.25+roofB*.75);
  vec3 darkB = mix(vec3(.095,.102,.249),vec3(.235,.208,.45),roofB);
  darkB += vec3(.28,.105,.024)*haloB;
  vec3 fogB = mix(glowB,darkB,night);
  // From the observation deck the open air above a roof is clear.
  // Pools of cold light gather between the rows below. Separate the
  // illuminated upper stories from those pools, even a mile away.
  float layerB = smoothstep(-36.,345.,worldPoint.y+.155*reachB);
  float rakeB = smoothstep(.27,.99,westB);
  vec3 inkB = mix(vec3(.072,.139,.335),vec3(.172,.107,.295),acrossB);
  vec3 highB = mix(vec3(.274,.486,.742),vec3(.501,.347,.632),acrossB);
  vec3 shadeB = mix(inkB,highB,.12+.85*layerB);
  vec3 rimB = mix(vec3(.203,.132,.315),vec3(.814,.325,.418),layerB);
  vec3 sunsetAirB = mix(shadeB,rimB,rakeB);
  sunsetAirB += vec3(.366,.196,.067)*haloB*(.14+.86*layerB);
  vec3 indigoB = mix(vec3(.044,.061,.194),vec3(.12,.158,.375),layerB);
  indigoB += vec3(.223,.071,.041)*haloB;
  fogB=mix(fogB,mix(sunsetAirB,indigoB,night),deckB*(1.-smoothstep(1170.,2670.,reachB)));
  // Daytime air: the palette above is the sunset painting, and duskB
  // only thins its rose warmth to a quarter by noon — the haze colour
  // itself stayed dark saturated blue-pink (about (.53,.62,.82) away
  // from the sun, (.64,.63,.78) toward it at the horizon) while both
  // skies' noon horizon is pale (.74,.82,.90) Real, (.76,.87,.91)
  // Comic, so far towers dissolved into a colour darker and greener-
  // poor than the sky behind them. As the sun climbs (same .06-.50
  // elevation ramp as sky/wash; sun.y is the elevation) the haze
  // leans toward that pale horizon, a little warm sunward, keeping
  // 38% of the painted palette for depth. dayB is exactly 0 at
  // sunset and all night, so the evening painting is untouched.
  float dayB=smoothstep(.06,.50,sun.y)*(1.-night);
  vec3 dayHazeB=vec3(.71,.80,.90)+vec3(.10,.02,-.06)*pow(forwardB,3.);
  fogB=mix(fogB,dayHazeB,.62*dayB);
  float glimmerB=smoothstep(.45,1.31,max(rgb.r,max(rgb.g,rgb.b)));
  float preserveB=.17*clamp(max(rgb.r,max(rgb.g,rgb.b))-1.,0.,1.);
  preserveB+=glimmerB*towerB*(.295+.35*night);
  vec3 washedB = mix(rgb,fogB,hazeB*(1.-preserveB));
  // Seen from above, the streets sink into a flat mist of rose and
  // blue and only the roofs and upper stories stay drawn.
  if(mist.x>0.){
    float dropB = max(0.,cameraPosition.y-worldPoint.y);
    float sunkB = mist.x*.7*(1.-exp(-dropB*.011))*exp(-max(0.,worldPoint.y+21.)*.029);
    vec3 mistB = mix(mix(vec3(.37,.41,.80),vec3(.72,.42,.64),forwardB),vec3(.065,.10,.30),night);
    washedB = mix(washedB,mistB,sunkB*(1.-min(1.,preserveB+.5*glimmerB)));
  }
  // Against the light each row of buildings is a paler, flatter shape
  // than the one in front, until the last burns out into the sky.
  // Only the shaded side fades. A lit cornice keeps its gold.
  vec3 burntB = washedB;
  if(mist.x>0.){
    float burnB = mist.x*sunsetB*(1.-night)*(1.-exp(-max(0.,reachB-30.)*.0026));
    float shadedB = 1.-smoothstep(.3,.62,max(washedB.r,max(washedB.g,washedB.b)));
    vec3 emberB = mix(vec3(.80,.47,.60),vec3(1.06,.68,.55),haloB);
    burntB = mix(washedB,emberB,.66*burnB*shadedB*(1.-min(1.,preserveB)));
  }
  return burntB;
}
`

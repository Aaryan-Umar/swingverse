import * as T from 'three'

export function firmament(ctx,sky){
  // Photographic HDRI (Poly Haven qwantani_dusk_2_puresky, CC0, 4K
  // equirect tonemapped to art/sky-hdri.webp): blended into the Real
  // sky on the PC grade, rotated so its dusk glow sits on the true
  // sun azimuth. Lazy-loaded; until it arrives (or if it fails) the
  // procedural sky stands alone.
  const hdri={value:null}
  new T.TextureLoader().load(new URL('../../art/sky-hdri.webp',import.meta.url).href,t=>{
    t.colorSpace=T.SRGBColorSpace;t.wrapS=T.RepeatWrapping;hdri.value=t
  },undefined,()=>{})
  const mat=new T.ShaderMaterial({
    name:'Hour of the swifts',
    uniforms:{...ctx.u,night:ctx.u.dusk,dye:{value:sky},leeward:{value:ctx.art.east??sky},hdri,hdriOn:{value:0}},
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
        #ifdef USE_REVERSED_DEPTH_BUFFER
        gl_Position.z=0.;
        #endif
      }`,
    fragmentShader:`
      uniform float time,night,paint,real;
      uniform vec4 weather,storm,day,extra;
      uniform sampler2D dye,leeward,hdri;
      uniform float hdriOn;
      uniform vec3 sun;
      varying vec3 direction;
      float skySeed(vec3 p) {
        p=fract(p*vec3(.1142,.1031,.1227));
        p+=dot(p,p.yzx+29.17);
        return fract((p.x+p.y)*p.z);
      }
      // A painting laid round the whole horizon without a seam or a
      // clamped, smeared edge. The old mapping ran u past both ends of
      // the sheet (arc*.229 spans 1.44 sheets over the circle), so a
      // third of the sky was the sheet's edge column stretched into
      // horizontal bands, and the atan branch cut jumped between the
      // sheet's two unlike edges: the hard vertical seam. Here u
      // advances exactly two sheets per revolution and is mirror-folded
      // into [0,1], so it is continuous at the branch cut and at every
      // fold; the painting simply mirrors where it meets itself.
      float foldSheet(float u){
        return abs(fract(u*.5+.5)*2.-1.);
      }
      // Seamless value noise on the dome itself (3D, so no azimuth seam
      // and no pole pinch) for the Real cloud deck.
      float cloudNoise(vec3 p){
        vec3 cell=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        float a=skySeed(cell),b=skySeed(cell+vec3(1.,0.,0.));
        float c=skySeed(cell+vec3(0.,1.,0.)),d=skySeed(cell+vec3(1.,1.,0.));
        float e=skySeed(cell+vec3(0.,0.,1.)),g=skySeed(cell+vec3(1.,0.,1.));
        float h=skySeed(cell+vec3(0.,1.,1.)),i=skySeed(cell+vec3(1.,1.,1.));
        return mix(mix(mix(a,b,f.x),mix(c,d,f.x),f.y),
                   mix(mix(e,g,f.x),mix(h,i,f.x),f.y),f.z);
      }
      float cloudFbm(vec3 p){
        float v=0.,amp=.55;
        for(int o=0;o<4;o++){
          v+=amp*cloudNoise(p);
          p=p*2.13+vec3(11.7,3.1,7.9);
          amp*=.52;
        }
        return v;
      }
      // Two octaves for the thin cirrus: it is a faint wash, and the
      // full fbm cost 32 hashes on every sky pixel even when clear.
      float cirrusFbm(vec3 p){
        return .62*cloudNoise(p)+.38*cloudNoise(p*2.13+vec3(11.7,3.1,7.9));
      }
      vec3 twilight(vec3 d,float h) {
        if(h<.074)return vec3(0.);
        vec3 field=d*148.;
        vec3 cell=floor(field);
        float spark=skySeed(cell);
        vec3 b=fract(field)-.5;
        float pin=1.-smoothstep(.032,.122,length(b));
        float light=pin*smoothstep(.9,.996,spark)*smoothstep(.076,.345,h);
        vec3 lunar=normalize(vec3(.692,.246,.761));
        vec3 dl=d-lunar;
        float dist=length(dl);
        float glow=.165*exp(-dist*10.)+.29*exp(-dist*47.);
        vec3 sphere=dl/.0179;
        sphere-=lunar*sqrt(max(0.,1.-dot(sphere,sphere)));
        float lit=smoothstep(-.09,.12,dot(sphere,sun));
        float bands=sin(1620.*dl.x+3070.*dl.y)*.023+cos(892.*dl.z-1051.*dl.y)*.037;
        float face=(1.-smoothstep(.017,.0187,dist))*(.115+(.89+bands)*lit);
        return vec3(.449,.638,.96)*(glow+light*.72)+vec3(1.18,1.12,1.04)*face;
      }
      void main(){
        vec3 ray=normalize(direction);
        vec2 east=ray.xz/max(length(ray.xz),.001);
        float arc=atan(east.x,-east.y);
        float height=asin(clamp(ray.y,-1.,1.));
        float glowDir=dot(east,normalize(sun.xz));
        float west=smoothstep(-.29,.66,glowDir);
        // Comic daytime: the painting is a sunset. As the sun climbs
        // (day.x is its elevation) the comic sky must become a daytime
        // sky and its disc must climb with the true sun — left alone,
        // noon kept a pink horizon and a sun disc pinned at y=.156
        // while the light came from overhead, which read as broken.
        float comicDay=smoothstep(.06,.50,day.x);
        vec3 comicSunDir=normalize(mix(normalize(vec3(sun.x,.156,sun.z)),sun,comicDay));
        float starward=dot(ray,comicSunDir);
        float h=smoothstep(-.12,.94,height);
        // The two paintings meet along a soft crescent that follows the sun.
        // Let the highest cirrus slide just a little faster than the cloud bank.
        float u0=foldSheet(.414+arc*.31831+.016*sin(.025*time)*(1.+h));
        float v0=.136+.90*(1.-exp(-3.76*max(-.08,height)))+.017*sin(4.*arc+.022*time);
        vec2 unroll=vec2(u0,clamp(v0,.015,.996));
        float skyway=atan(-east.x,east.y);
        vec2 u2=vec2(foldSheet(.445+skyway*.31831+.027*sin(.018*time)),clamp(.014+1.32*height,.015,.997));
        vec3 back=texture2D(leeward,u2).rgb;
        float cloud=dot(back,vec3(.31,.56,.13));
        vec3 direct=texture2D(dye,unroll).rgb;
        vec3 celadon=mix(vec3(.96,.674,.68),vec3(.239,.292,.585),smoothstep(-.02,.83,height));
        vec3 cool=mix(celadon,back*vec3(.92,.934,1.03)+vec3(.07,-.021,.028),.78);
        vec3 zenith=vec3(.117,.167,.406);
        direct=mix(direct,zenith,smoothstep(.382,.88,height));
        vec3 air=mix(cool,direct,west);
        air=mix(air,zenith,smoothstep(.817,1.445,height));
        float clouds=(mix(cloud,dot(direct,vec3(.31,.56,.13)),west)-.45)*(1.-smoothstep(.54,1.05,height));
        float nightPhase=max(0.,glowDir);
        vec3 evening=mix(vec3(.214,.314,.572)+vec3(.279,.103,.052)*pow(nightPhase,4.),vec3(.025,.071,.203),smoothstep(-.055,.413,height));
        evening+=vec3(.222,.166,.287)*clouds*(1.-.71*h);
        evening+=vec3(.116,.049,.101)*back.r*back.r*(1.-h)*(1.-west);
        evening+=vec3(.068,.005,.082)*smoothstep(-.8,.87,east.x)*(1.-h);
        evening-=vec3(.064,.043,0.)*smoothstep(.045,.23,height)*(1.-h);
        if(night>.001)evening+=twilight(ray,height);

        // A narrow peach wash still catches the underside of the cloud bank.
        float horizonLight=smoothstep(-.08,.038,height)*(1.-smoothstep(.066,.558,height));
        float key=smoothstep(.06,.24,height);
        float rose=(1.-.83*west)*horizonLight;
        float warmth=clamp(.51+2.1*(back.r-back.b),.0,1.);
        vec3 blush=(mix(vec3(.135,-.068,-.067),vec3(.183,-.115,-.126),warmth)*rose+
          (.35+.45*west)*vec3(.089,-.043,-.054)*horizonLight);
        air+=.83*blush*(.94-.34*key);
        air=mix(air,evening,night);
        if(comicDay>.001){
          // A printed daytime sky over the same painting: cyan-cream
          // horizon (still warm toward the sun), saturated blue zenith,
          // and the painting's own cloud shapes lifted to white.
          vec3 dayHorizon=mix(vec3(.76,.87,.91),vec3(.93,.83,.65),west*.38);
          vec3 daySky=mix(dayHorizon,vec3(.19,.45,.86),smoothstep(-.02,.72,height));
          float dayCloud=clamp(clouds*1.5+.16,0.,1.)*(1.-smoothstep(.48,1.05,height));
          daySky=mix(daySky,vec3(.97,.98,.99),dayCloud*.72);
          air=mix(air,daySky,comicDay*(1.-night));
        }
        float disc=1.-smoothstep(.000115,.000148,1.-starward);
        vec3 sunset=(exp((starward-1.)*19.)*vec3(.223,.117,.068)
          +exp((starward-1.)*85.)*vec3(.406,.195,.055)
          +exp((starward-1.)*570.)*vec3(.531,.34,.116))*mix(1.,.30,comicDay);
        air+=(sunset+disc*vec3(1.88,1.70,1.27))*(1.-night);
        if(real>.001){
          // Real sky: exponential height falloff (a linear smoothstep ramp
          // bands and smears at sunset), palettes keyed to true sun
          // elevation (day.x), and the disc/glow centred on the true sun
          // direction rather than the comic starward point (fixed y=.156,
          // which offset and smeared the sunset glow).
          float elev=day.x;
          float up=clamp(ray.y,0.,1.);
          float horizonBand=exp(-up*5.5);
          float midBand=exp(-up*1.9);
          float duskAmt=1.-smoothstep(.02,.42,abs(elev+.03));
          float dayAmt=smoothstep(-.04,.38,elev);
          float nightAmt=1.-smoothstep(-.28,-.05,elev);
          vec3 zenith=mix(vec3(.10,.16,.38),vec3(.16,.34,.68),dayAmt);
          zenith=mix(zenith,vec3(.012,.025,.075),nightAmt);
          // The horizon is not one colour all the way round: warm only
          // toward the sun, a rose Belt of Venus opposite it at dusk,
          // cool blue-grey at the sides. One uniform orange horizon
          // read as a smeared band behind every building.
          float sunward=pow(max(0.,glowDir),2.2);
          float anti=pow(max(0.,-glowDir),2.2);
          vec3 horizon=mix(vec3(.42,.44,.58),vec3(.74,.82,.90),dayAmt);
          horizon=mix(horizon,vec3(.98,.52,.28),sunward*(1.-dayAmt*.85));
          horizon=mix(horizon,vec3(.62,.38,.46),anti*duskAmt*.75);
          horizon=mix(horizon,vec3(.05,.08,.17),nightAmt);
          vec3 physical=mix(zenith,horizon,horizonBand*.92);
          physical=mix(physical,mix(horizon,zenith,.45),midBand*.35*(1.-horizonBand));
          // Warm forward-scatter lobe around the sun's azimuth, strongest
          // in a thin layer at the horizon near sunset.
          float az=pow(max(0.,glowDir),3.);
          physical+=vec3(.85,.38,.14)*az*horizonBand*duskAmt*.75;
          physical+=vec3(.45,.22,.10)*az*midBand*duskAmt*.30;
          float belt=exp(-pow((up-.10)*7.,2.));
          physical+=vec3(.30,.13,.16)*anti*belt*duskAmt*(1.-nightAmt);
          // Sun disc (slightly enlarged, soft limb) plus two glow lobes,
          // reddening and fading as the sun sets.
          float cosSun=dot(ray,sun);
          float sunUp=smoothstep(-.035,.015,elev);
          vec3 sunTint=mix(vec3(1.15,.42,.16),vec3(1.05,.88,.70),smoothstep(0.,.45,elev));
          float realDisc=smoothstep(.99982,.99996,cosSun);
          float glow=exp((cosSun-1.)*18.)*.30+exp((cosSun-1.)*140.)*.55
            +exp((cosSun-1.)*900.)*.8;
          physical+=(realDisc*2.6+glow)*sunTint*sunUp*(1.-storm.y*.75);
          // Cloud deck: seamless procedural fbm projected on a deck
          // above the camera and drifting with the wind, not the
          // painting's luminance (its bright cyan sky read as cloud and
          // its clamped edge smeared into bands). Cover lowers the
          // density threshold; rain cloud is darker and lower, its
          // underside darker than its tops. A thin stretched cirrus
          // layer rides above the deck even when it is clear.
          float cover=clamp(storm.y,0.,1.);
          float rainAmt=clamp(weather.x,0.,1.);
          float cirrusAmt=0.;
          if(up>.01&&nightAmt<.92){
            float cirrus=cirrusFbm(ray*vec3(1.6,9.,1.6)+vec3(time*.0022,0.,time*.0009));
            cirrusAmt=smoothstep(.52,.86,cirrus)*(.10+.30*cover)
              *smoothstep(.015,.14,up)*(1.-nightAmt*.8);
          }
          physical=mix(physical,mix(vec3(.85,.55,.48),vec3(.92,.94,.97),dayAmt),
            clamp(cirrusAmt,0.,.55)*(1.-rainAmt*.7));
          if(cover>.01){
            vec2 deck=ray.xz/(up+.24);
            vec3 cp=vec3(deck*.85+vec2(time*.006*(.4+storm.x),time*.0021),4.7);
            float f=cloudFbm(cp);
            float f2=cloudFbm(cp*2.7+vec3(19.3,7.1,2.9));
            float field=f*.78+f2*.34;
            float density=smoothstep(.80-cover*.58-rainAmt*.14,
              1.04-cover*.52-rainAmt*.10,field);
            density*=smoothstep(-.01,.055,up);
            density=clamp(density,0.,1.);
            vec3 cloudCol=mix(vec3(.30,.32,.38),vec3(.72,.75,.80),dayAmt);
            cloudCol=mix(cloudCol,vec3(.20,.22,.27),rainAmt*.75);
            cloudCol=mix(cloudCol,vec3(.04,.05,.09),nightAmt);
            cloudCol*=(.72+.38*smoothstep(-.02,.55,height));
            // Tops catch the light, bellies stay dark: shade by the
            // same field that shaped the deck, warm toward the sun.
            cloudCol*=.72+.55*clamp((field-.45)*1.6,0.,1.);
            cloudCol+=vec3(.55,.24,.08)*az*(.35+.65*horizonBand)*duskAmt*(1.-rainAmt*.6);
            cloudCol+=vec3(.16,.07,.10)*anti*belt*duskAmt;
            // Lightning lights the cloud underside from inside the deck.
            cloudCol+=vec3(.50,.58,.85)*storm.z*(.25+.75*density)
              *(1.-smoothstep(.08,.65,height));
            physical=mix(physical,cloudCol,clamp(density*(.45+.55*cover)+density*rainAmt*.2,0.,.97));
          }
          // Overcast wash between the banks: dark slate in a storm,
          // pale in thin daytime cloud, near-black at night.
          vec3 overcast=mix(vec3(.15,.17,.22),vec3(.44,.48,.54),dayAmt);
          overcast=mix(overcast,vec3(.24,.27,.33),rainAmt*.7);
          overcast=mix(overcast,vec3(.025,.035,.07),nightAmt);
          physical=mix(physical,overcast,cover*(.30+.28*rainAmt));
          physical+=twilight(ray,height)*nightAmt*(1.-cover*.85);
          if(extra.w>.001){
            // PC sky (High+Real): the photographic-HDRI role from
            // the polyhaven-sky skill, played procedurally so no
            // 4K binary joins the bundle -- a second finer cloud
            // deck with sun-lit edges, a sun corona, and city
            // glow at the horizon, all aligned to the true sun.
            vec2 deck2=ray.xz/(up+.18);
            float fine=cloudFbm(vec3(deck2*2.6+vec2(time*.004,time*.0013),9.1));
            float fineAmt=smoothstep(.58,.92,fine)*smoothstep(.02,.16,up)
              *(.16+.4*cover)*(1.-nightAmt*.85)*(1.-rainAmt*.6);
            vec3 fineCol=mix(vec3(.88,.62,.52),vec3(.96,.97,.99),dayAmt);
            fineCol+=vec3(.5,.22,.07)*az*duskAmt;
            physical=mix(physical,fineCol,clamp(fineAmt,0.,.6));
            float corona=exp((cosSun-1.)*7.)*.16+exp((cosSun-1.)*34.)*.22;
            physical+=corona*sunTint*sunUp*(1.-storm.y*.8);
            float cityGlow=exp(-up*9.)*(.10+.30*nightAmt);
            physical+=vec3(.45,.34,.22)*cityGlow*(1.-cover*.5);
            // Photographic HDRI blended over the procedural deck: the
            // equirect is rotated so its dusk glow (brightest at
            // u=0.604) tracks the true sun azimuth, weighted strongest
            // at dusk, fading at noon/night and under storm cover so
            // the dynamic cycle and weather still own the sky.
            if(hdriOn>.5){
              float sunAz=atan(sun.x,sun.z);
              float rot=sunAz-0.654;
              float ca=cos(rot),sa=sin(rot);
              vec3 hr=vec3(ca*ray.x-sa*ray.z,ray.y,sa*ray.x+ca*ray.z);
              vec2 huv=vec2(atan(hr.x,hr.z)/6.28318+.5,
                .5-asin(clamp(hr.y,-1.,1.))/3.14159);
              vec3 photo=texture2D(hdri,huv).rgb;
              float w=extra.w*(.25+.75*duskAmt)*(1.-nightAmt*.8)
                *(1.-cover*.75)*(1.-rainAmt*.6);
              physical=mix(physical,photo*1.15,clamp(w,0.,.8));
            }
          }
          air=mix(air,physical,real);
        }
        // Below the horizon: comic violet, or a neutral ground haze in Real.
        vec3 below=mix(vec3(.26,.227,.446)*(1.-.68*night),
          vec3(.30,.33,.38)*(.25+.75*smoothstep(-.25,.6,day.x)),real);
        below=mix(below,vec3(.52,.64,.77),comicDay*(1.-real)*(1.-night));
        air=mix(air,below,1.-smoothstep(-.16,.012,height));
        // Weather fog in the sky itself: the horizon dissolves into the
        // same colour wash.frag fogs the city toward (horizon palette
        // desaturated by cloud/fog, whitened by snow, lifted by flash),
        // strongest in a thin layer at eye level and thinning overhead,
        // so fog is a depth cue, not a grey wall behind the towers.
        float fogAmt=clamp(weather.z*1.12+weather.x*.16+weather.y*.34,0.,1.);
        if(fogAmt>.01){
          float fDay=smoothstep(-.04,.38,day.x);
          float fNight=1.-smoothstep(-.28,-.05,day.x);
          vec3 fogCol=mix(vec3(.98,.52,.28),vec3(.74,.82,.90),fDay);
          fogCol=mix(fogCol,vec3(.05,.08,.17),fNight);
          float grey=dot(fogCol,vec3(.30,.55,.15));
          fogCol=mix(fogCol,vec3(grey),clamp(.22*storm.y+.55*weather.z,0.,1.));
          fogCol*=1.-.30*storm.y*(1.-.5*weather.z)*smoothstep(-.15,.3,day.x);
          vec3 white=vec3(.30,.33,.40)+vec3(.52,.53,.52)*smoothstep(-.1,.5,day.x);
          fogCol=mix(fogCol,white,clamp(weather.y,0.,1.)*.45);
          fogCol=mix(fogCol,vec3(.72,.80,1.),clamp(storm.z,0.,1.)*.55);
          float layer=exp(-max(ray.y,0.)*4.2);
          float fogMix=fogAmt*(layer*.92+(1.-layer)*.14)*mix(.4,1.,real);
          air=mix(air,fogCol,clamp(fogMix,0.,.96));
        }
        // Lightning sky illumination: blue-white, strongest at the
        // horizon and under cloud, not a flat exposure lift. (The
        // cloud-deck lighting above is Real-only; this reaches both
        // styles, gentler in Comic.)
        if(storm.z>.003){
          float up2=clamp(ray.y,0.,1.);
          air+=vec3(.45,.53,.78)*storm.z
            *(.14+.60*exp(-up2*3.))*(.35+.65*storm.y)*mix(.4,1.,real);
        }
        // Ordered-ish dither at 1/255 breaks gradient banding in both styles.
        air+=(skySeed(vec3(gl_FragCoord.xy,7.))-0.5)/255.;
        gl_FragColor=vec4(air,1.);
      }`,
    side:T.BackSide,depthWrite:false
  })
  ctx.tick(()=>{mat.uniforms.hdriOn.value=hdri.value?1:0})
  const shell=new T.Mesh(new T.SphereGeometry(10,40,22),mat)
  shell.name='Evening sky'
  shell.frustumCulled=false
  shell.renderOrder=1000
  ctx.scene.add(shell)
}

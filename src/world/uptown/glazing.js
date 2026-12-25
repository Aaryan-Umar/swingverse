// vBay = bay count, storey count and relative aperture. vHouse stores
// the atlas row, parcel seed, width and height in metres.
export const declarations = /* glsl */`
flat in vec4 vBay,vHouse,vCoat;
flat in vec2 vFamily;
uniform sampler2D rooms,figures;
vec3 apartment(vec2 cell){
  vec3 a=fract(cell.xyx*vec3(.3171,.3199,.3473)+vHouse.y*vec3(.143,.157,.121));
  a+=dot(a,a.yzx+17.37);
  return fract((a.xxy+a.yzz)*a.zyx);
}
`

export const glazing = /* glsl */`
{
  vec2 grid=vCard*vBay.xy;
  vec2 dxGrid=dFdx(grid), dyGrid=dFdy(grid);
  vec2 line=clamp((abs(dxGrid)+abs(dyGrid))*.62,.0004,.52);
  vec2 wallUV=vCard*vHouse.zw;
  vec2 verge=min(wallUV,vHouse.zw-wallUV);
  vec4 water=texture2D(strokeSheet,page*vec2(.030,.012)+vHouse.y*.23);
  float stain=(water.r+water.g-1.)*.23+(s.g-.5)*.137;
  float age=vFamily.y/30., deco=vFamily.x/16.;
  vec4 brush=texture2D(strokeSheet,page*vec2(.26,.028)+deco);
  float weather=smoothstep(.34,.61,brush.g+.3*(water.a-.5));
  float pigment=.5+paint*.5;
  float dusk=.32+.68*(1.-night);
  float chalk=(s.b-.5)*.15+(b.r-.5)*.082;
  // Brush-wide tide marks and the cooler damp base of a building.
  lit*=1.+paint*(stain+chalk*.72+(weather-.46)*.147);
  lit+=paint*stain*vec3(.16,.035,-.10);
  lit*=.68+.32*smoothstep(.01,.73,verge.y+.14*stain);
  lit*=.73+.27*smoothstep(0.,2.,wallUV.y);
  lit+=vec3(.052,.009,.026)*(1.-smoothstep(.0,.153,verge.x))*(.5+bright);
  int style=int(round(vHouse.x));
  if(style>=0){
    bool tower=style==3, horizontal=style==4;
    bool masonry=style==0||style==1, fluted=style==2;
    float clear=tower?1.:(horizontal?.53:.0);
    vec2 cell=floor(grid);
    vec2 loc=grid-cell-.5;
    vec3 temper=apartment(cell);
    vec3 run=apartment(vec2(floor(cell.x*(tower?.219+.146*age:.38)),cell.y+131.));
    float floorLight=apartment(vec2(.5,cell.y+71.)).r;
    float seed=fract(vHouse.y*.241);
    float bay=apartment(vec2(cell.x+17.,.5)).z;
    float shake=mix(s.g,b.r,.44)-.5;
    float accent=clamp(.5+3.4*(water.b-.5)+1.2*shake,.0,1.);
    // Independent textile blinds. The fabric leaves a narrow line of
    // reflected light at the hem, only visible on the nearest panes.
    float blind=step(.79,run.g)*step(.31,temper.r);
    float draw=.32+.39*run.b+.21*temper.b;
    float climate=.5*smoothstep(-12.,122.,p.y)+.5*vCard.y;
    // The floor and the apartment both influence whether a light is on.
    // Long strips in offices, adjacent pairs in private apartments.
    float gathering=mix(run.r,temper.r,tower||horizontal?.235+.245*deco:.52);
    float late=smoothstep(.83,.992,floorLight)*(.181+.112*clear);
    float brightRoom=smoothstep(.793,.854,gathering+late+.16*(seed-.5));
    float dimRoom=smoothstep(.57,.705,gathering+late);
    float warm=brightRoom+dimRoom*(1.-brightRoom)*.46;
    float lamp=step(.5,brightRoom), soft=step(.52,dimRoom);
    // Vary the cadence by row and column. Neighbours with their lights
    // on never share the same silhouette, even in an all-night office.
    vec2 drift=floor(cell*vec2(.339,.263)+vec2(seed,deco));
    float choice=fract(.383*cell.x+.211*cell.y+.052*(temper.g-.5)+seed);
    float shifting=drift.x+drift.y;
    float design=mix(floor(choice*9.),9.+mod(cell.x+2.*cell.y+shifting,4.),soft);
#ifdef ROOM_PICTURES
    // A map that defines ROOM_PICTURES lights its rooms from that many
    // pictures of the sheet, hashed by window and row.
    design=mix(design,mod(13.+floor(fract(.6180*cell.x+.3819*cell.y+.2713*shifting+temper.g)*ROOM_PICTURES),16.),lamp);
#else
    design=mix(design,13.+mod(cell.x+cell.y+shifting,3.),lamp);
#endif
    // Keep the reflection in the same direction on paired windows.
    bool turn=(dot(vec3(.94,0.,.26),N)<0.)!=(temper.b>.778);
    float dir=turn?-1.:1.;
    vec2 fill=vBay.zw;
    vec2 cut=loc/fill+.5;
    // A small reveal, seen in perspective when skimming the facade.
    float slant=dot(eye,vec3(N.z,0.,-N.x));
    float recess=(.056-clear*.049)*(1.-smoothstep(24.,133.,dist));
    vec2 jamb=vec2(slant,eye.y)*recess;
    vec2 offset=cut-jamb;
    vec2 pos=clamp(offset,.0,1.);
    vec2 edge=abs(loc)-fill*.5;
    vec2 a=1.-smoothstep(-line,line,edge);
    float aperture=a.x*a.y;
    vec2 inside=smoothstep(vec2(.0),line*.65+.005,min(offset,1.-offset));
    float deep=inside.x*inside.y;
    vec2 atlas=vec2(.0625,.166666667);
    vec2 tex=vec2(design,5.-vHouse.x)+.5+(pos-.5)*vec2(.977*dir,.985);
    vec2 scale=atlas*vec2(dir,1.)/fill;
    vec2 gx=clamp(dxGrid*scale,-atlas*.16,atlas*.16);
    vec2 gy=clamp(dyGrid*scale,-atlas*.16,atlas*.16);
    vec3 room=textureGrad(rooms,atlas*tex,gx,gy).rgb;
    // A few tenants pass through a pool of light. Project at room depth,
    // in metres, so the same figure can cross two very different bays.
    if(soft>.5 && temper.g>.672 && dist<116. && aperture>.01){
      float role=floor(fract(temper.b*3.629+bay)*4.);
      bool walking=role<2.;
      float pace=1.13+.338*temper.r;
      float clock=time*(walking?pace/1.44:.17)+run.g*7.;
      float frame=floor(fract(clock)*8.);
      vec2 size=vHouse.zw/vBay.xy;
      vec2 roomPoint=(offset-.5)*size*fill;
      roomPoint.y+=.5*size.y;
      roomPoint-=.326*vec2(slant,eye.y);
      float runLength=size.x+3.61;
      float person=walking?(fract(time*pace/runLength+temper.b)-.5)*runLength:(temper.b-.5)*size.x*.638;
      float direction=run.b>.5?-1.:1.;
      vec2 spot=vec2((roomPoint.x*direction-person)*.53+.5,roomPoint.y*.522);
      if(min(spot.x,spot.y)>.008 && max(spot.x,spot.y)<.992){
        vec2 sprite=(spot+vec2(frame,3.-role))*vec2(.125,.25);
        vec2 mask=textureLod(figures,sprite,clamp(log2(max(.036*dist,1.)),0.,2.1)).rg;
        float amount=(1.-smoothstep(86.,116.,dist))*.916;
        vec3 silhouette=mix(vec3(.097,.088,.186),vec3(.301,.118,.21),temper.r);
        room=mix(room,silhouette,mask.r*amount)+vec3(.376,.232,.117)*mask.g*amount;
      }
    }
    float curtain=smoothstep(draw-line.y,draw+line.y,pos.y);
    float chin=curtain-smoothstep(draw+.023-line.y,draw+.023+line.y,pos.y);
    vec3 shade=mix(vec3(.204,.17,.262),vec3(.405,.24,.287),run.g);
    room=mix(room,shade+room*.21,.82*blind*curtain);
    room+=vec3(.23,.12,.064)*chin*blind;
    room*=vec3(.876,.91,.97)+temper.gbr*vec3(.154,.1,.105);
    room*=.86+.28*temper.b;
    room+=vec3(.07,.045,.018)*max(0.,bay-.63);
    // Wet limestone sills, the black print at the foot of a mullion,
    // and runoff trails which continue into the spandrel below.
    float row=loc.y+fill.y*.5;
    float width=1.-smoothstep(-line.x,line.x,edge.x-.048);
    float ledge=width*(smoothstep(-.041-line.y,-.041+line.y,row)-smoothstep(-line.y,line.y,row));
    float shadowLine=width*(smoothstep(-.085-line.y,-.085+line.y,row)-smoothstep(-.04-line.y,-.04+line.y,row));
    float header=smoothstep(.008-line.y,.052+line.y,edge.y)*width;
    float ends=1.-smoothstep(.027,.081,abs(edge.x)+.033*(water.a-.5));
    float rimPaint=.5+.5*paint;
    float drip=ends*header*max(0.,-loc.y)*(.29+.31*water.g);
    vec3 lip=mix(vec3(.62,.52,.48),vTint,.37);
    if(masonry||style==5){
      lit*=1.-.31*shadowLine-drip*rimPaint;
      lit+=ledge*(.128+bright*.113)*lip*(.34+.66*(1.-night))*(.7+.52*temper.b);
      float lintel=width*(smoothstep(-line.y,line.y,edge.y)-smoothstep(.051-line.y,.051+line.y,edge.y));
      if(loc.y>0.)lit+=lintel*lip*(.034+.067*seed);
    } else {
      float column=.5-abs(loc.x);
      float flange=1.-smoothstep(.029-line.x,.029+line.x,column);
      float tongue=1.-smoothstep(.014-line.x,.014+line.x,abs(column-.076));
      float jambs=1.-smoothstep(.015-line.x,.015+line.x,abs(edge.x-.04));
      float waterline=smoothstep(.314-line.y,.314+line.y,loc.y);
      if(fluted){
        lit*=.62+.38*(1.-width)+.31*flange+.18*tongue;
        lit+=vec3(.14,.108,.052)*jambs*(.41+.63*bright);
        lit+=vec3(.22,.107,.041)*ledge;
      }else{
        lit*=.79+.25*waterline-.23*flange-.34*shadowLine;
        lit+=lip*ledge*(.19+.21*bright);
      }
    }

    // The drag of rain down the wall, repointed brickwork and ceramic
    // bands at the feet of apartment windows.
    float summer=(.24+.38*age)*pigment;
    float runnel=smoothstep(.44,.67,brush.g+.07*(b.g-.5)-.17*edge.y);
    float scar=smoothstep(.62,.72,w.g+.25*(water.b-.5));
    if(masonry||fluted||style==5){
      float streak=ends*max(.0,-loc.y)*.8+max(.0,.4-weather);
      lit*=1.+summer*((runnel-.5)*.16+scar*.21-.4*streak);
      lit+=vec3(.047,.036,.02)*scar*accent*summer;
      if(masonry&&age>.49) {
        float blot=smoothstep(.45,.92,w.b+shake*.62+(water.r-.5));
        lit+=blot*vec3(.098,.049,.017)*pigment*dusk;
      }
    }
    // A deliberately simplified opposite skyline at street width. Its
    // reflection moves across the fixed painted interiors as the eye moves.
    vec3 ray=reflect(-eye,N);
    float paneDepth=48./max(.27,dot(ray,N));
    vec3 street=p+ray*paneDepth;
    float avenue=dot(street,vec3(N.z,0.,-N.x));
    float course=floor((avenue+4.)*.044);
    float reflection=apartment(vec2(course,.25)).z;
    float horizon=street.y-8.-reflection*(53.+p.y*.22);
    float sky=smoothstep(-2.,2.,horizon);
    float west=clamp(.45+.55*dot(ray,sun),0.,1.);
    float alignment=max(0.,dot(ray,sun));
    float glare=pow(alignment,22.);
    float streak=pow(alignment,106.);
    float strip=fract((p.y+18.)*.016+vCard.x*.34+age);
    float flare=smoothstep(.82,.97,strip+.014*(s.g-.5));
    float shine=clamp(.47+ray.y*.68+glare*.36,0.,1.);
    vec3 overcast=mix(vec3(.095,.135,.28),vec3(.48,.49,.78),shine);
    overcast=mix(overcast,vec3(.98,.43,.32),west*west*.73);
    overcast+=vec3(.87,.46,.31)*glare+vec3(1.47,.793,.42)*streak;
    vec3 metal=mix(vec3(1.),vTint*1.03+vec3(.49,.54,.52),clear*.91);
    overcast*=metal;
    vec3 nearSky=mix(vec3(.092,.075,.176),vec3(.22,.214,.39),reflection);
    // Broad lozenges of a different value on each curtain wall, as if
    // the long lines had been inked by hand on separate cel layers.
    nearSky*=metal*(.84+.23*temper.b);
    vec3 city=mix(nearSky,overcast,sky);
    city*=.73+.24*temper.b+.138*climate+.087*accent;
    city+=clear*flare*vec3(.066,.058,.098);
    city+=vec3(.126,.034,-.042)*(bay-.44)*clear;
    city+=vec3(.094,.044,.026)*(weather-.5)*paint;
    city=mix(city,city*vec3(.18,.29,.65),night);
    float silver=clamp(.157+.387*clear+.22*rim+.15*(temper.b-.5),.064,.79);
    silver=clamp(silver+vCoat.a,.05,.81)*(1.-.54*warm);
    float luminous=.71+.29*dimRoom+.24*brightRoom;
    luminous*=1.-night*(.32-.48*warm);
    vec3 glassColor=mix(room*luminous,city,silver);
    if(tower||horizontal){
      // A broken diagonal catches only on uninterrupted ribbons of glass.
      // The reflected edge moves with the viewer. The rain stays fixed.
      float rayline=fract((avenue*.017+street.y*.033)*.48-.27*deco);
      float sha=smoothstep(.36,.49,rayline+.046*weather);
      float glint=sha*(1.-smoothstep(.516,.683,rayline));
      vec3 flash=vec3(.065,.122,.207)*(.2+.8*sky)*dusk;
      glassColor+=flash*glint*(.41+accent)*(.51+.62*paint);
      glassColor*=mix(vCoat.rgb,vec3(1.),warm*.383);
      lit*=mix(vec3(1.),vCoat.rgb,.53);
    }
    glassColor+=glare*(1.-night)*vec3(.33,.161,.079)*(.37+.55*clear)*bright;
    glassColor+=streak*vec3(.47,.18,.097)*(.7+.3*clear)*bright*(.54+.66*temper.g);
    float ink=1.-smoothstep(.004,.027+line.x,min(pos.x,1.-pos.x));
    glassColor*=1.-ink*.32;
    glassColor+=vec3(.058,.026,.008)*bright*(.3+temper.g);
    glassColor+=vec3(.17,.054,.19)*(water.g-.5)*paint;
    // Real style close-up: sash rails and mullions, a window AC unit
    // in some masonry bays, grime settled in the pane corners. All
    // in the existing finish — no geometry, no extra draw calls —
    // and faded by distance so far facades keep their cadence.
    if(real>.001){
      float nearDetail=real*(1.-smoothstep(55.,150.,dist));
      vec2 pw=fwidth(pos)+.002;
      vec3 frameCol=mix(vec3(.16,.15,.17),vec3(.42,.40,.38),temper.b)
        *(.55+.45*bright);
      float sash=(1.-smoothstep(.014,.014+pw.y,abs(pos.y-.52)))
        *step(.5,masonry||fluted?1.:0.);
      float mullion=(1.-smoothstep(.010,.010+pw.x,abs(pos.x-.5)))
        *step(.5,masonry?1.:0.);
      float transom=(1.-smoothstep(.010,.010+pw.y,abs(pos.y-.80)))
        *step(.5,(tower||horizontal)?1.:0.);
      float frameEdge=1.-smoothstep(.0,.035+pw.x,min(pos.x,1.-pos.x));
      frameEdge=max(frameEdge,1.-smoothstep(.0,.035+pw.y,min(pos.y,1.-pos.y)));
      glassColor=mix(glassColor,frameCol,
        clamp(max(max(sash,mullion),transom)*nearDetail
          +frameEdge*real*.55,0.,1.));
      // Window air-conditioner: grey box, vent slats, drip shadow.
      float ac=step(.80,temper.z)*step(.5,masonry?1.:0.)*(1.-warm)
        *nearDetail;
      if(ac>.001){
        vec2 acBox=step(vec2(.16,.015),pos)*step(pos,vec2(.84,.30));
        float inAc=acBox.x*acBox.y;
        float slats=.72+.28*sin(pos.y*190.);
        vec3 acCol=vec3(.52,.54,.55)*slats*(.5+.5*bright);
        glassColor=mix(glassColor,acCol,inAc*ac);
        float drip=(1.-smoothstep(.0,.05,abs(pos.x-.5)))
          *smoothstep(.30,.015,pos.y)*step(pos.y,.015);
        lit*=1.-drip*ac*.18;
      }
      float cornerGrime=(1.-smoothstep(.0,.30,pos.y))
        *(smoothstep(.65,1.,abs(pos.x-.5)*2.));
      glassColor*=1.-cornerGrime*nearDetail*.22;
    }
    // In shadow the reveal stays much darker than the view through it.
    vec3 reveal=lit*vec3(.48,.49,.72)+vec3(.018,.008,.025);
    glassColor=mix(reveal,glassColor,deep);
    lit=mix(lit,glassColor,aperture);
  }
}
`

export const membrane = /* glsl */`
{
  vec2 felt=p.xz*vec2(.37,.19);
  vec4 dust=texture2D(strokeSheet,p.xz*vec2(.048,.067));
  vec4 dye=texture2D(strokeSheet,p.xz*vec2(.17,.71)+.57);
  vec2 strips=fract(felt+vec2(.019*(b.g-.5),.0));
  float seam=1.-smoothstep(.0,.035+fwidth(felt.x),min(strips.x,1.-strips.x));
  float feltPatch=step(.24,fract(dot(floor(felt),vec2(.216,.438))));
  float curb=min(min(vCard.x,vCard.y),min(1.-vCard.x,1.-vCard.y));
  float tar=smoothstep(.47,.71,dust.r*.61+dye.b*.39+.04*feltPatch);
  lit*=.61+.39*smoothstep(.001,.044,curb+.003*(dust.b-.5));
  lit*=.91+.07*feltPatch-.25*seam+(dust.g-.5)*.21;
  lit+=paint*vec3(.15,.04,.126)*(dye.g-.5);
  lit=mix(lit,lit*.69+vec3(.09,.14,.23)*(.23+rim)+solar*.47*tap,.58*tar);
  if(real>.001){
    // Gravel aggregate speckle, cross seams, ponding stain rings and
    // pale metal flashing at the parapet curb — the roof read from
    // swinging height, faded before it can alias.
    float roofNear=real*(1.-smoothstep(90.,260.,dist));
    vec2 gravelCell=floor(p.xz*7.);
    float gravel=fract(sin(dot(gravelCell,vec2(12.9898,78.233)))*43758.5453);
    lit*=1.+(gravel-.5)*.16*roofNear;
    vec2 cross=fract(p.xz*vec2(.37,.11)+vec2(0.,.37));
    float crossSeam=1.-smoothstep(.0,.03+fwidth(cross.y),min(cross.y,1.-cross.y));
    lit*=1.-crossSeam*.20*roofNear;
    float pond=smoothstep(.58,.78,dust.r*.55+dye.g*.45);
    float pondRing=smoothstep(.50,.58,dust.r*.55+dye.g*.45)*(1.-pond);
    lit=mix(lit,lit*vec3(.72,.78,.88),pond*.35*roofNear);
    lit*=1.-pondRing*.18*roofNear;
    float flashing=1.-smoothstep(.012,.05,curb);
    lit=mix(lit,vec3(.46,.48,.50)*(.45+.55*bright),flashing*real*.5);
  }
}
`

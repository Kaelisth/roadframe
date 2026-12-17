/** Metric markings in surveyed station / unsigned metres from the left
 * paint edge. These are part of the PBR surface (and reflected in it).
 * A signed smooth racing line, fitted to the bend upstream and downstream,
 * is packed in the unused material channel of the closed-course surface. */
export const gridPaint=/*glsl*/`
  #ifdef RF_CIRCUIT
    if(raceway){
      float s=vRoadDistance;
      float x=vRoad.x-.5*width;
      float pitch=max(edgeSoft,.006),lengthAA=max(.011,alongSoft);
      float fine=(1.-smoothstep(.079,.77,pitch));
      float detail=1.-smoothstep(.12,.84,lengthAA);
      float abrasion=smoothstep(.045,.26,grain);
      vec3 ivory=vec3(.693,.689,.625)*(.74+.31*grain);
      vec3 carmine=vec3(.611,.019,.026)*(.83+.29*grain);
      float curbMask=1.-smoothstep(-.123-pitch,-.118+pitch,fromEdge);
      float period=mod(s,3.)-1.5;
      float cord= mix(.5,smoothstep(-lengthAA,lengthAA,period),1.-smoothstep(.2,1.25,lengthAA));
      vec3 curb=mix(carmine,ivory,cord);
      float seam=1.-smoothstep(.005,.025+lengthAA,abs(period));
      curb*=1.-.32*seam*detail;
      diffuseColor.rgb=mix(diffuseColor.rgb,curb,curbMask*(1.-bore));
      float paint=(1.-smoothstep(.068-pitch,.071+pitch,abs(fromEdge-.068)))*fine;
      // Expansion saw cuts and the staggered rectangular grid outlines,
      // twenty positions back from the white timing stripe.
      float check=s<2.?s:s-3308.413;
      float edge=abs(check);
      float mask=1.-smoothstep(.493-lengthAA,.5+lengthAA,edge);
      float block=mod(floor(x*4.)+floor(check*4.),2.);
      vec3 checker=mix(vec3(.013),ivory,mix(.58,block,fine*detail));
      diffuseColor.rgb=mix(diffuseColor.rgb,checker,mask*step(-.056,fromEdge));
      paint=max(paint,(1.-smoothstep(.064-lengthAA,.067+lengthAA,abs(edge-.59)))*detail);
      if(s>3141.&&s<3307.){
        float cell=mod(3308.413-s-5.-8.*step(0.,x)+6.,16.)-6.;
        float line=abs(abs(x)-2.85);
        float side=(1.-smoothstep(.049-pitch,.052+pitch,abs(line-1.17)))*fine;
        float mark=(1.-smoothstep(.049-lengthAA,.052+lengthAA,abs(cell)))*detail;
        float corner=max(side*step(0.,cell)*step(cell,2.14),mark*step(line,1.21));
        float nose=1.-smoothstep(.036-lengthAA,.039+lengthAA,abs(cell+.43));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.73,.461,.027),nose*detail*step(line,.61));
        paint=max(paint,corner);
      }
      float split=1.-smoothstep(.059-pitch,.061+pitch,abs(x));
      float broken=1.-smoothstep(1.45-lengthAA,1.46+lengthAA,abs(mod(s,9.)-4.5));
      if((s>53.&&s<807.)||(s>954.&&s<2073.))paint=max(paint,.53*split*broken*fine);
      float pit=s<203.?s:s-3308.413;
      if(pit> -217.&&pit<155.){
        float off=vRoad.x-1.34*smoothstep(-217.,-100.,pit)*(1.-smoothstep(88.,155.,pit));
        paint=max(paint,(1.-smoothstep(.071-pitch,.074+pitch,abs(off)))*fine);
      }
      diffuseColor.rgb=mix(diffuseColor.rgb,ivory,paint*(.72+.28*abrasion));
      // Overlapping rubber arcs. A tight exit gets a denser black line,
      // and narrow parallel grooves only survive at grazing distance.
      float across=x-vRoad.w*width*.714;
      float rut=abs(abs(across)-.859);
      float band=1.-smoothstep(.067,.65+pitch,rut);
      float smear=1.-smoothstep(.28,2.45,abs(across));
      float groove=(.5+.5*cos(171.*rut+.25*sin(.73*s)))*(1.-smoothstep(.003,.031,pitch));
      float rubber=(.31*smear+.44*band+.154*groove*band)*(.38+1.34*abs(vRoad.w));
      float tread=1.-smoothstep(.041,.34+pitch,abs(abs(across+.22+.21*sin(.32*s))-.84));
      rubber+=tread*abs(vRoad.w)*.64;
      wheelWear=max(wheelWear,rubber);
      diffuseColor.rgb*=1.-min(.527,rubber*(.71-.28*grain));
    }
  #endif
`

export const galleryLamps=/*glsl*/`
  #ifdef RF_CIRCUIT
    if(raceway){
      float s=vRoadDistance,x=vRoad.x-.5*vRoad.y;
      float pool=pow(max(.0,.5+.5*cos(s*.785398)),2.);
      float louvre=1.-smoothstep(1.2,3.8,abs(mod(s+2.2*x,10.)-5.));
      float clerestory=(1.-uNightFactor)*louvre*(1.-smoothstep(-4.,3.,x));
      vec3 light=vec3(1.24,.669,.341)*(.487+.381*pool)+vec3(.245,.358,.513);
      light+=vec3(1.43,1.61,1.81)*clerestory;
      // An alternating pool below each actual lamp. The matched period
      // wraps exactly at the timing line, including a lap in reverse.
      float lampStep=3308.413/112.;
      float lamp=floor((s-12.)/lampStep+.5);
      float m=s-12.-lamp*lampStep;
      float across=x-(.5*vRoad.y-1.47)*(mod(lamp,2.)*2.-1.);
      float hot=exp2(-.025*m*m-.037*across*across);
      float edge=max(0.,abs(x)-.5*vRoad.y+1.02);
      float occlusion=1.-.32*edge*.5;
      outgoingLight*=occlusion;
      vec3 warm=mix(vec3(1.23,.831,.531),vec3(1.06,1.12,1.15),.33+.27*cos(lamp*1.13));
      outgoingLight+=warm*uNightFactor*diffuseColor.rgb*(1.27*hot+.076);
      outgoingLight=mix(outgoingLight,outgoingLight*.19+diffuseColor.rgb*light,bore);
    }
  #endif
`

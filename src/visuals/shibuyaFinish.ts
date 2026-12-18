/** Finish the measured upper storeys without burning an aerial photo's
 * shadows, fluorescent lights or reflections into the scene at all hours.
 * The survey contributes colour, glazing and facade relief. Window bays
 * use real metre spacing and storey counts even if the image is absent. */
export const shibuyaFinish=/*glsl*/`
  float seed=vWallStyle.z;
  float height=vWallStyle.y;
  float h=vFacadeSurface.y;
  float family=rfHash(vec2(seed,2.48));
  float glazing=smoothstep(29.,93.,height);
  vec3 cladding=mix(vec3(.42,.477,.52),vec3(.613,.556,.477),family);
  float field=0.;
  #ifndef RF_FAST
    if(uTokyoReady && vCladding.x>0.){
      vec3 scan=texture2D(uTokyoAlbedo,vec2(vCladding.x,1.-vCladding.y)).rgb;
      float luma=dot(scan,vec3(.299,.587,.114));
      // Preserve low frequency bands and architectural whites. A little
      // saturation survives desaturation by the haze and the ACES shoulder.
      scan=clamp(mix(vec3(luma),scan,1.19),.09,.97);
      field=1.-smoothstep(.245,.565,luma);
      cladding=mix(cladding,scan*scan*.97+scan*.281,.865);
    }
  #endif
  if(abs(vFacadeSurface.x)>.455){
    float ridge=rfHash(vec2(floor(h*3.5),seed));
    diffuseColor.rgb*=cladding*(.489+ridge*.135)*(1.-uNightFactor*.37);
    pane=.102+.136*field;
  } else {
    float floors=vWallStyle.x;
    float pitch=mix(3.31,4.1,glazing);
    if(floors>=2.)pitch=clamp((height-.96)/floors,2.91,4.84);
    else pitch=height/max(1.,floor(height/pitch+.5));
    float ribbon=clamp(glazing*.82+step(.572,family)*.53+.08,0.,1.);
    float gap=mix(.155,.021,ribbon);
    float sill=mix(.244,.108,ribbon);
    float head=mix(.836,.935,ribbon);
    float width=mix(2.26,1.41,ribbon)*(.89+.18*family);
    vec2 grid=vec2((vFacadeUV.x-1024.)/width,(h-1.)/pitch);
    vec2 aa=clamp(.67*fwidth(grid),.0025,.36);
    vec2 unit=fract(grid),room=floor(grid);
    vec3 eye=normalize(vToEye);
    vec2 view=clamp(eye.xy/max(.24,abs(eye.z)),vec2(-2.),vec2(2.));
    float glint=pow(1.-min(1.,abs(eye.z)),3.);
    float rand=rfHash(room+vec2(seed,1.));
    float office=rfHash(vec2(floor(room.x*.25),room.y+seed));
    float lintel=rfBand(unit.y,head-.084,head+.015,aa.y);
    float frame=rfBand(unit.x,.483,.517,aa.x)*(1.-ribbon*.7);
    float rail=rfBand(unit.y,head-.172,head-.146,aa.y);
    float arch=rfBand(unit.x,gap,1.-gap,aa.x)*rfBand(unit.y,sill,head,aa.y);
    vec2 paneUV=(unit-vec2(gap,sill))/vec2(1.-gap*2.,head-sill);
    float detail=1.-smoothstep(.13,.67,aa.x+aa.y);
    float roof=1.-smoothstep(height-.96,height-.28,h);
    float openings=smoothstep(2.95,5.81,height)*roof;
    float reveal=1.;
    #ifndef RF_FAST
      vec2 ray=paneUV-.053*view;
      reveal=.21+.79*rfBand(ray.x,0.,1.,aa.x)*rfBand(ray.y,0.,1.,aa.y);
      vec3 tone=roomLight(paneUV,eye,room,seed,aa.x+aa.y);
    #else
      vec3 tone=mix(vec3(.57,.82,1.),vec3(1.64,.96,.48),rand)*.67;
    #endif
    float jamb=max(frame,rail*.694);
    float reflection=.089+.551*glint;
    float sky=smoothstep(-.23,.28,-eye.y+.11*rand);
    vec3 glass=mix(vec3(.018,.048,.061),vec3(.075,.138,.184),office);
    glass+=mix(vec3(.041,.066,.097),vec3(.246,.36,.453),sky)*reflection*(1.-uNightFactor*.72);
    glass=mix(glass,cladding*.616,.27)*(.79+.28*rand)*(1.-.31*lintel)*(1.-.53*jamb)*reveal;
    float spandrel=rfBand(unit.y,.021,.095,aa.y);
    cladding*=1.-.339*glazing-.24*lintel+.157*spandrel;
    cladding*=1.-.26*detail*(1.-rfBand(unit.x,.011,.989,aa.x));
    // The plate image supplies the larger pattern, the glazing shader
    // gives the reveals an independent view direction and level of light.
    pane=mix(.37+.35*ribbon,arch,detail)*openings;
    diffuseColor.rgb*=mix(cladding,glass,pane*(.63+.24*field+.124*ribbon));
    float power=.93*smoothstep(.553,.827,office)*(.47+rand*.74)+.28*step(.951,rand);
    interior=tone*power*(1.-.75*jamb)*reveal*(.54+.61*field+.17*ribbon);
    interior+=reflection*vec3(.024,.06,.107)*sky;
  }
`

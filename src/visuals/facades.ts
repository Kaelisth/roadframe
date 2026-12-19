import type { WebGLProgramParametersWithUniforms } from 'three'

import { shibuyaFinish } from './shibuyaFinish'

const varyings = /* glsl */ `
  varying vec2 vFacadeUV;
  varying vec2 vCladding;
  varying vec4 vFacadeSurface;
  // Whole-metre facades land exactly at transitions in the artwork hash.
  // Interpolation can otherwise send adjacent pixels to different posters.
  flat varying vec3 vWallStyle;
  flat varying float vParcel;
  varying vec3 vToEye;
`

const library = /* glsl */ `
  uniform float uNightFactor;
  uniform float uCityStyle;
  uniform vec3 uGroundTint;
  uniform vec3 uSourceGround;
  uniform sampler2D uStorefronts;
  #ifndef RF_FAST
    uniform sampler2D uTokyoAlbedo;
    uniform bool uTokyoReady;
  #endif

  float rfHash(vec2 p) {
    vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
  }
  float rfBand(float p, float lo, float hi, float aa) {
    return smoothstep(lo-aa,lo+aa,p) * (1.0-smoothstep(hi-aa,hi+aa,p));
  }
  vec3 atlas(float id, vec2 uv) {
    vec2 tile = vec2(mod(id,4.),3.-floor(id*.25));
    return texture2D(uStorefronts,(tile+clamp(uv,vec2(.008,.019),vec2(.992,.981)))*.25).rgb;
  }

  vec3 cityPrint(float id, vec2 uv) {
    if (id<2.) return atlas(12.+id,uv);
    vec2 quarter=vec2(mod(id,2.),mod(floor((id-2.)*.5),2.));
    return atlas(14.+floor((id-2.)*.25),.5*(quarter+clamp(uv,vec2(.012,.021),vec2(.988,.979))));
  }

  // An interior ray intersects the side walls, ceiling or rear of each room.
  // Projected ceiling strips and blinds stay behind the moving window frames.
  vec3 roomLight(vec2 pane, vec3 eye, vec2 room, float seed, float softness) {
    vec2 ray = -eye.xy / max(.21,eye.z);
    vec2 local = pane-.5;
    vec2 dir = step(vec2(0.),ray)*2.-1.;
    vec2 hit = (.5-dir*local)/max(abs(ray),vec2(.0001));
    float depth = min(1.,min(hit.x,hit.y));
    vec2 p = local+ray*depth;
    float back = step(.999,depth);
    float edge = mix(.72,1.,back);
    float ceiling = smoothstep(.425,.5,p.y);
    float strip = ceiling * rfBand(depth,.20,.30,.06+softness);
    float divider = rfBand(p.x,.18,.218,.012+softness);
    float roller = rfHash(room+vec2(3.,seed));
    float blind = smoothstep(.43-.35*roller,.455-.35*roller,local.y);
    float slats = .65 + .25*sin(local.y*93.)*(1.-smoothstep(.02,.08,softness));
    float shutter = mix(1.,slats,blind*step(.31,roller));
    float sill = smoothstep(-.45,.12,p.y);
    float furnishings = (1.-smoothstep(-.38,-.18,p.y)) * smoothstep(.1,.2,abs(p.x-.10));
    float brightness = (.29 + .46*sill + 1.7*strip) * edge * shutter *
                       (1.-.55*divider)*(1.-.77*furnishings);
    float warm = smoothstep(.22,.75,rfHash(vec2(floor(room.x/4.),room.y+seed)));
    return mix(vec3(.62,1.22,1.78),vec3(1.92,1.03,.48),warm)*brightness;
  }`

const surface = /* glsl */ `
  float pane = 0.;
  vec3 interior = vec3(0.);
  if(vParcel< -1.5) {
    // Street openings. Recessed soffit lights and tiled returns share
    // the existing building draw and are filtered in physical metres.
    bool ceiling=vParcel> -2.5;
    vec2 m=vFacadeUV;
    vec2 q=m*(ceiling?vec2(.41,.67):vec2(.81,1.64));
    vec2 aa=max(fwidth(q),vec2(.002));
    vec2 line=smoothstep(.007-aa*.51,.007+aa*.51,.5-abs(fract(q)-.5));
    float amount=1.-smoothstep(.13,.56,max(aa.x,aa.y));
    float joint=mix(1.,.73+.27*line.x*line.y,amount);
    float panel=rfHash(floor(q));
    diffuseColor.rgb*=joint*(1.+(panel-.5)*.17*amount);
    if(ceiling){
      vec2 gap=abs(fract(m/vec2(4.87,4.48))-.5)*vec2(4.87,4.48);
      vec2 lamp=1.-smoothstep(vec2(.82,.11)-aa,vec2(.82,.11)+aa,gap);
      pane=lamp.x*lamp.y*amount;
      interior=vec3(9.2,7.8,5.6);
    }else{
      diffuseColor.rgb*=mix(.38,1.,smoothstep(.49,1.32,m.y));
      float rail=rfBand(m.y,1.23,1.39,aa.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.59,.21,.053),rail);
    }
  } else if(vParcel<-.5){
    ${shibuyaFinish}
  } else if (vFacadeUV.y > 2048.) {
    // Faceted towers. Box UVs would stretch or shear the floor spacing at
    // the tapered end of a glazed triangle. Height is in metres here.
    float finish=floor(vFacadeUV.y-2048.+.5);
    vec2 grid=vec2(vFacadeUV.x/1.56,vFacadeSurface.y/3.83);
    vec2 footprint=max(fwidth(grid),.001);
    vec2 tile=fract(grid);
    float mask=rfBand(tile.x,.033,.967,footprint.x*.63)*rfBand(tile.y,.134,.965,footprint.y*.61);
    float suite=rfHash(vec2(floor(grid.x*.2),floor(grid.y)));
    float light=rfHash(floor(grid));
    float detail=1.-smoothstep(.44,1.3,footprint.x+footprint.y);
    float edge=pow(1.-abs(normalize(vToEye).z),3.);
    vec3 skin=mix(vec3(.17,.26,.34),vec3(.44,.57,.63),edge);
    skin*=.78+.18*light;
    pane=mix(.76,mask,detail);
    diffuseColor.rgb=mix(vec3(.20,.23,.24),skin,pane);
    interior=mix(vec3(.27,.56,1.),vec3(1.,.76,.46),light)*smoothstep(.52,.84,suite)*(.49+.57*light);
    if(finish==2.){
      pane=1.;
      interior=vec3(1.,1.86,3.19);
      diffuseColor.rgb=vec3(.47,.69,.84);
    } else if(finish==3.){
      diffuseColor.rgb=vec3(.56,.63,.68);
      pane=.68; interior=vec3(.04,.062,.091);
    } else if(finish==6.){
      pane=.86;
      diffuseColor.rgb=vec3(.87,.78,.58);
      interior=vec3(2.52,1.72,.84);
    } else if(finish==7. || finish==8.){
      // Frosted lantern behind the folded, horizontal veil.
      float f=sin(grid.x*.25+vFacadeSurface.y*.267)*.5+.5;
      vec3 wash=mix(vec3(.255,.57,1.09),vec3(.97,.68,.48),f);
      interior=wash*(finish==7.?.47:1.36);
      diffuseColor.rgb=finish==7.?vec3(.27,.4,.47):vec3(.71,.76,.81);
      pane=.91;
    } else if(finish==4.||finish==5.){
      float crease=rfBand(fract(grid.x*2.),.13,.39,footprint.x*1.42);
      float raised=mix(.37,crease,detail);
      diffuseColor.rgb=(finish==4.?vec3(.49,.29,.13):vec3(.15,.27,.36))*(.6+.78*raised);
      pane=.64; interior=vec3(.19,.41,.62)*raised;
    }
  } else if (vFacadeUV.y < 0. && vWallStyle.z<8192.) {
    diffuseColor.rgb *= vec3(.60,.64,.66);
    if(vFacadeUV.y < -2048.) {
      // A row of shōji and dark timber studs registered to the same bay
      // spacing and sill as the physical joinery, including clipped edges.
      float levels=floor((-vFacadeUV.y-2048.)/128.+.5);
      float y=vFacadeUV.y+2048.+128.*levels;
      vec2 grid=vec2(vFacadeUV.x,y);
      vec2 st=fract(grid),aa=clamp(fwidth(grid),.006,.24);
      float high=1.-smoothstep(.12,.62,max(aa.x,aa.y));
      float sill=rfBand(st.y,.20,.799,aa.y);
      float lower=smoothstep(-.12,.03,y);
      float lintel=rfBand(st.y,.167,.849,aa.y);
      float frame=rfBand(st.x,.089,.911,aa.x)*lintel;
      float bay=rfBand(st.x,.126,.874,aa.x)*sill;
      float divider=1.-smoothstep(.008,.013+aa.x,abs(st.x-.5));
      float screen=high*max(divider,.7*(1.-smoothstep(.019,.019+aa.x*4.,abs(fract(st.x*4.+.5)-.5))));
      float post=1.-smoothstep(.017,.032+aa.x,abs(st.x-.5)-.466);
      float timber=max(post,1.-rfBand(st.y,.05,.947,aa.y));
      float inside=1.-smoothstep(levels-.041,levels+.032,y);
      float room=inside*lower;
      vec3 wood=vec3(.108,.054,.035)*(.8+.28*cos(grid.y*91.));
      vec3 plaster=diffuseColor.rgb*mix(.69,.96,smoothstep(.05,.38,st.y));
      vec3 cladding=mix(plaster,wood,max(frame,timber*high)*room);
      vec3 baseStone=vec3(.15,.139,.128)*(.8+.19*rfHash(floor(grid*vec2(4.,9.))));
      vec3 glass=mix(vec3(.018,.038,.051),vec3(.095,.157,.187),st.y);
      glass=mix(glass,wood,screen);
      pane=bay*room;
      diffuseColor.rgb=mix(baseStone,mix(cladding,glass,pane),lower);
      float occupied=rfHash(floor(grid));
      float glow=occupied>.47?1.:.049;
      interior=vec3(1.87,.869,.312)*glow*(.21+.68*st.y)*(1.-.811*screen);
    } else if(vFacadeUV.y < -1400.) {
      // Recessed cottage windows with voile, pelmet and a cool sky reflection.
      vec2 st = vec2(vFacadeUV.x,mod(vFacadeUV.y,256.));
      float open = rfBand(st.x,.14,.84,.057);
      float pleats = .85+.11*cos(st.x*102.);
      pane = .91;
      float sheen = smoothstep(.03,.97,st.y);
      diffuseColor.rgb *= .45+.84*sheen;
      diffuseColor.rgb += vec3(.11,.087,.065)*(1.-open)*pleats;
      if(vFacadeUV.y>-1650.)
        interior = vec3(.92,.45,.17)*(.25+.75*st.y)*mix(.74*pleats,1.,open)*(1.-smoothstep(.82,1.,st.y));
    } else if(vFacadeUV.y < -512. && vFacadeUV.y > -1200.) {
      bool slate = vFacadeUV.y > -768.;
      bool stone = vFacadeUV.y < -960.;
      vec2 course = vFacadeUV + vec2(0.,slate?640.:stone?1024.:896.);
      course *= slate?vec2(3.2,4.4):stone?vec2(1.43,3.05):vec2(.31,4.32);
      float row = floor(course.y);
      course.x += stone ? rfHash(vec2(row,.96)) : .5*mod(row,2.);
      float grain = rfHash(floor(course));
      vec2 size = max(vec2(.004),fwidth(course));
      vec2 seam = .5-abs(fract(course)-.5);
      vec2 ink = clamp((seam-(stone?.043:.035))/size+.5,0.,1.);
      float alias = 1.-smoothstep(.22,1.,max(size.x,size.y));
      float pigment = (stone?.70:.85) + (stone?.5:.28)*grain;
      float gap = min(ink.y,slate||stone?ink.x:.83+.17*ink.x);
      diffuseColor.rgb *= mix(.91,pigment*(.59+.41*gap)*(.88+.22*fract(course.y)),alias);
      if(slate) diffuseColor.rgb *= .81+.21*smoothstep(.015,.068,abs(vFacadeUV.y+640.));
    }
  } else if (abs(vFacadeSurface.x) < .5) {
    vec4 vWall = vec4(vFacadeUV.x,vWallStyle);
    float lengthX = max(vWall.y,.25);
    float facadeX = lengthX - vWall.x;
    float y = vFacadeUV.y;
    float seed = mod(floor(vWall.w+.5),4096.);
    float style = fract((seed*251.+83.)/1024.);
    bool paris = uCityStyle==1.;
    bool manhattan = uCityStyle==3.;
    bool tower = vWall.z>26.;
    float era = floor(vWall.w/16384.);
    bool tenement = era==1., deco = era==2.;
    bool surveyed = vParcel>=64.;
    bool residence = surveyed && mod(floor(vParcel/128.),2.)==1.;
    bool clapboard = surveyed && tenement;
    bool curtain = surveyed ? era==3. : !(tenement || deco) && ((tower && style<(manhattan ? .44 : .56) && !paris) || (tower && vWall.z>85.));
    bool stone = deco || paris || (!surveyed && style>.69 && !tenement);
    float storey = max(3.,min(4.25,vWall.z/max(1.,floor(vWall.z/3.53+.5))));
    float floors = mod(vParcel,64.);
    float extra = residence ? .11 : .74;
    if(floors>1.) storey = (vWall.z-extra)/floors;
    float lobby = min(vWall.z,storey+extra);
    // A steep parcel has additional doors below its nominal ground
    // floor. Retain the sill rhythm all the way to the downhill end.
    bool basement=mod(floor(vWall.w/8192.),2.)>.5;
    float spacing = clapboard ? 3.63 : curtain ? 1.64 : stone ? 2.59 : 2.06;
    float bays = max(1.,floor(lengthX/spacing+.5));
    vec2 grid = vec2(facadeX*bays/lengthX, (y-lobby)/storey);
    vec2 tile = fract(grid), room = floor(grid);
    vec2 aa = clamp(.66*fwidth(grid),vec2(.0035),vec2(.38));
    float farFade = smoothstep(.12,.62,aa.x+aa.y);
    float wallGap = curtain ? .024 : tenement ? .204 : stone ? .188 : .06;
    float base = curtain ? .079 : paris ? .09 : stone ? .185 : .247;
    float top = curtain ? .872 : paris ? .909 : stone ? .861 : .817;
    float light = rfHash(vec2(room.x+seed,room.y));
    float suite = rfHash(vec2(floor(room.x/3.),room.y+seed));
    float power = smoothstep(.62,.81,suite) * (.48+.72*light);
    power += step(.925,light)*.41;
    vec3 eye = normalize(vToEye);
    float reflection = .035+.57*pow(1.-abs(eye.z),3.);
    float floorTone = rfHash(vec2(seed,room.y));
    float warm = rfHash(vec2(seed+123.,38.));
    vec3 brick = mix(vec3(.14,.166,.195), vec3(.50,.43,.345), warm);
    if (stone) brick = mix(vec3(.62,.54,.433),vec3(.395,.274,.21),paris ? .13 : warm);
    if (tenement) brick = mix(vec3(.77,.56,.43),vec3(.52,.44,.43),warm);
    if (curtain) brick = mix(vec3(.036,.049,.07),vec3(.105,.15,.17),warm);
    if (clapboard) brick = mix(vec3(.76,.75,.73),vec3(.52,.52,.49),warm);
    if (surveyed && deco) brick = mix(vec3(.72,.69,.635),vec3(.51,.473,.42),warm);
    if (surveyed && !tenement && !deco && !curtain) brick = vec3(.46,.439,.413);
    vec3 glass = mix(vec3(.018,.052,.079),vec3(.061,.146,.185),floorTone);
    float horizon = smoothstep(-.23,.38,-eye.y + (light-.5)*.08);
    glass += mix(vec3(.054,.089,.12),vec3(.19,.32,.44),horizon) * (reflection+.19) * (1.-uNightFactor*.57);
    float side = rfBand(tile.x,wallGap,1.-wallGap,aa.x);
    pane = side * rfBand(tile.y,base,top,aa.y);
    vec2 windowUV = (tile-vec2(wallGap,base))/vec2(1.-wallGap*2.,top-base);
    float mullion = rfBand(tile.x,.485,.515,aa.x) * (curtain ? .14 : .78);
    float transom = rfBand(tile.y,top-.142,top-.124,aa.y);
    float frame = max(mullion,transom*.83);
    float lip = rfBand(tile.y,base-.047,base-.012,aa.y);
    float shadow = rfBand(tile.y,top-.11,top+.011,aa.y)*.45;
    float coping = rfBand(tile.y,.919,.949,aa.y);
    float joint = (1.-rfBand(tile.x,.008,.992,aa.x))*.29;
    brick *= (1.-joint + .49*lip + .26*coping);
    glass *= (1.-shadow)*(1.-.61*frame)*(.78+.34*light);
    #ifdef RF_FAST
      vec3 roomTone = mix(vec3(.41,.75,.95),vec3(1.32,.71,.36),floorTone)*.71;
    #else
      vec3 roomTone = roomLight(windowUV,eye,room,seed,aa.x+aa.y);
      // Projected jambs and top reveal. The near-side reveal narrows when
      // looking directly into a bay, and widens at grazing incidence.
      vec2 slip = clamp(eye.xy/max(.24,abs(eye.z)),vec2(-2.),vec2(2.))*(stone?.064:.032);
      vec2 recess = windowUV-slip;
      float inset = rfBand(recess.x,0.,1.,aa.x)*rfBand(recess.y,0.,1.,aa.y);
      roomTone *= .17+.83*inset;
      glass *= .41+.59*inset;
      if (paris || stone) {
        vec2 coursing = vec2(facadeX*.78,y*1.63);
        coursing.x += .5*mod(floor(coursing.y),2.);
        vec2 grout = abs(fract(coursing+.5)-.5);
        float joints = 1.-smoothstep(.006,.023+aa.y,min(grout.x,grout.y));
        brick *= 1.-joints*.26*(1.-smoothstep(.014,.089,aa.x+aa.y));
      }
      if (paris && y>lobby) {
        // Wrought iron, stone balcony slabs and alternating mansard dormers.
        float continuous = max(step(.98,1.-abs(room.y-1.)),step(.98,1.-abs(room.y-4.)));
        float apron = max(continuous,rfBand(tile.x,.12,.88,aa.x));
        float iron = rfBand(tile.y,.325,.362,aa.y)+rfBand(tile.y,.107,.132,aa.y);
        float spindles = rfBand(fract(tile.x*12.),.42,.592,aa.x*5.)*(1.-smoothstep(.022,.083,aa.x));
        iron += spindles*rfBand(tile.y,.104,.329,aa.y);
        iron = min(1.,iron)*apron;
        roomTone *= 1.-iron;
        glass = mix(glass,vec3(.012,.017,.022),iron);
        brick = mix(brick,vec3(.04,.05,.058),iron);
        brick *= 1.+(.95*rfBand(tile.y,.018,.065,aa.y)-.34*coping)*apron;
        float attic = smoothstep(vWall.z-storey-.4,vWall.z-storey+.3,y);
        brick = mix(brick,vec3(.135,.152,.165),attic);
      } else if (clapboard) {
        float grain = y*6.5;
        float clarity = 1.-smoothstep(.3,.92,fwidth(grain));
        brick *= 1.+clarity*(fract(grain)*.15-.32*(1.-rfBand(fract(grain),.08,.94,.041)));
        float trim = rfBand(tile.x,.145,.855,aa.x)*rfBand(tile.y,.18,.874,aa.y);
        brick = mix(brick,vec3(.94,.91,.855),trim);
        brick *= .73+.27*smoothstep(0.,.09,1.-tile.y);
        float sash=rfBand(tile.y,.477,.51,aa.y);
        glass=mix(glass,vec3(.62,.61,.57),sash);
        roomTone*=1.-sash;
      } else if (tenement) {
        // Running bond on the older walk-ups. Fade the mortar to a solid
        // colour as soon as individual courses become sub-pixel.
        vec2 bond=vec2(facadeX*4.56,y*13.08);
        vec2 footprint=max(vec2(.002),fwidth(bond));
        bond.x+=.5*mod(floor(bond.y),2.);
        vec2 joint=.5-abs(fract(bond)-.5);
        vec2 mortar=clamp(.5+(vec2(.022,.06)-joint)/footprint,0.,1.);
        float grit=rfHash(floor(bond));
        brick*=mix(1.,.78+.38*grit+.52*max(mortar.x,mortar.y),1.-smoothstep(.26,1.,footprint.y));
        brick*=1.+.81*lip-.32*rfBand(tile.y,top,top+.067,aa.y);
      } else if (deco) {
        float wing = abs(tile.x-.5);
        // Projecting limestone piers with bronze spandrels.
        float trim=rfBand(wing,.335,.416,aa.x);
        float bronze=rfBand(tile.x,wallGap,1.-wallGap,aa.x);
        brick *= vec3(1.16,1.16,1.13)*(1.+.23*trim-.43*rfBand(wing,.297,.34,aa.x));
        brick = mix(brick,vec3(.126,.105,.091)*(1.+.45*lip+.42*coping),bronze);
      } else if (manhattan && !curtain) {
        float pier = rfBand(fract(grid.x*.333333),.0,.069,aa.x*.35);
        brick *= vec3(.84,.77,.68)*(1.+.56*pier-.19*coping);
        if (tower) {
          brick *= vec3(1.12,1.10,1.05);
          brick *= 1.-.32*rfBand(tile.x,.015,.086,aa.x);
        }
      }
    #endif
    interior = roomTone * power * (1.-.93*frame) * (1.-shadow);
    vec3 skin = mix(brick,glass,pane);
    skin = mix(skin,mix(brick,glass,.62),farFade*.66);
    if (basement) {
      // A level foundation exposed along a downhill frontage. Continue
      // courses below the entrance without duplicating the shop artwork.
      vec2 bond=vec2(facadeX*.85,y*1.82);
      bond.x+=.5*mod(floor(bond.y),2.);
      vec2 jointWidth=clamp(fwidth(bond),.007,.35);
      vec2 gap=.5-abs(fract(bond)-.5);
      vec2 rock=smoothstep(vec2(.008),vec2(.022)+jointWidth*.2,gap);
      float stoneTone=.68+.24*rfHash(floor(bond)+seed);
      skin=mix(vec3(.232,.197,.159),vec3(.277,.285,.296),warm)*stoneTone*(.55+.45*min(rock.x,rock.y));
      float recess=rfBand(fract(grid.x*.59),.23,.77,aa.x)*rfBand(fract(y/3.1),.265,.778,aa.y);
      float grille=rfBand(fract(y*7.1),.233,.923,aa.y*6.);
      pane=recess*.37;
      skin=mix(skin,vec3(.045,.055,.064)*(.49+grille),recess);
      interior=vec3(.17,.116,.063);
    } else if (y < lobby && lengthX > 1.55) {
      float bays = max(1.,floor(lengthX/8.1+.5));
      float bay = facadeX*bays/lengthX;
      vec2 front = vec2(fract(bay),(y-.23)/max(lobby-.23,.25));
      // Keep shop fascia flush. The interior slides behind the glazing.
      float inside = 1.-smoothstep(.66,.74,front.y);
      vec2 view = clamp(eye.xy/max(.24,eye.z),vec2(-1.),vec2(1.));
      vec2 shopUV = front - view*vec2(.085,.041)*inside;
      float shopSeed = rfHash(vec2(seed+17.,floor(lengthX*2.)));
      float store = floor(mod(12.*shopSeed + floor(bay)*5.,12.));
      vec3 goods = atlas(store,shopUV);
      float pier = rfBand(front.x,.052,.948,.012)*rfBand(front.y,.047,.974,.013);
      float door = rfBand(fract(front.x*5.),.027,.973,.018);
      float lit = (.75+.33*light) * (1.-.29*inside);
      if (paris) lit *= .77;
      float glazing = pier*mix(1.,door,inside);
      skin = mix(brick*.63,goods*.76 + glass*.31*inside,glazing);
      pane = glazing;
      interior = goods * lit * mix(1.79,1.08,inside);
      interior += vec3(.78,.92,1.1)*reflection*.19*inside;
      // Non-retail lobbies break up rows of light boxes. Bronze mullions
      // frame a recessed stone wall, entrance doors and a warm ceiling strip.
      if(residence){
        // Painted garage doors under clapboard bays, not a row of identical shop windows.
        float panel=rfBand(front.x,.085,.693,.016)*rfBand(front.y,.0,.76,.027);
        float stile=rfBand(front.x,.777,.909,.013)*rfBand(front.y,.041,.776,.017);
        float lamp=rfBand(front.y,.815,.873,.016)*rfBand(front.x,.779,.907,.012);
        float joint=rfBand(fract(front.y*6.41),.03,.96,.07);
        float glazing=rfBand(front.y,.558,.692,.013)*rfBand(fract(front.x*10.),.079,.921,.079);
        skin=mix(brick*.71,vec3(.53,.51,.48)*(.67+.28*joint),panel);
        pane=stile+panel*glazing+lamp;
        skin=mix(skin,glass,pane);
        interior=vec3(1.56,.84,.44)*(.067+.16*front.y+lamp*1.2);
      } else if (shopSeed < (tower ? .33 : .17) || lengthX<3.) {
        float columns = rfBand(front.x,.106,.894,.017);
        float sockets = rfBand(fract(front.x*4.),.033,.967,.017);
        float entrance = columns * sockets * rfBand(front.y,.044,.913,.014);
        float ceiling = rfBand(front.y,.798,.841,.015);
        vec3 timber = mix(vec3(.057,.034,.029),vec3(.315,.208,.138),.55+.26*cos(shopUV.x*83.));
        vec3 lobbyColor = mix(glass,timber,.37+.33*front.y);
        skin = mix(brick*.61,lobbyColor,entrance);
        interior = vec3(1.,.724,.433)*(ceiling*2.84+.34*front.y+.033);
        pane=entrance;
      }
    } else if (lengthX > 5. && y > lobby && y < 24. && vWall.z>10.) {
      float adType = fract(((seed+37.+floor(lengthX))*251.+83.)/1024.);
      float density = residence ? 0. : paris ? .028 : manhattan ? (era>0. ? .088 : .59) : uCityStyle==0. ? .49 : .18;
      float w = min(lengthX*.79,min(10.6,(vWall.z-lobby-.6)*.63));
      float h = w*1.46;
      float anchor = (lengthX-w)*mix(.12,.88,fract(((seed+13.)*251.+83.)/1024.));
      vec2 p = vec2((facadeX-anchor)/w,(y-lobby-.24)/h);
      if (adType < density && min(p.x,p.y)>0. && max(p.x,p.y)<1.) {
        float panel = rfBand(p.x,.02,.98,.007)*rfBand(p.y,.015,.985,.006);
        float art = mod(seed+floor(lengthX*3.)+floor(vWall.z)+floor(abs(vFacadeSurface.x)*2.),10.);
        vec3 printColor = cityPrint(art,vec2(1.-p.y,p.x));
        pane = panel;
        skin = mix(vec3(.06),printColor*.73,panel);
        interior = printColor * 1.04;
      }
    }
    float nearBase = basement ? .83 : smoothstep(.16,.85,y);
    diffuseColor.rgb *= skin*(.41+.59*nearBase);
    interior *= nearBase;
    // A low, cool sheen below the glass gives the floors a readable reveal.
    interior += reflection*vec3(.034,.061,.10)*horizon;
  } else if (vFacadeSurface.y < 0.) {
    diffuseColor.rgb *= uGroundTint/uSourceGround;
  } else {
    float roofTone = .5+.5*sin(vFacadeSurface.y*.69);
    diffuseColor.rgb *= mix(vec3(.141,.17,.205), vec3(.27,.30,.34),roofTone)*mix(1.,.63,uNightFactor);
  }`

export function finishFacades(shader: WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 wallProfile;
      ${varyings}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vFacadeUV = uv.y < -512. || uv.y > 2048. ? uv : vec2(wallProfile.x * .03125,uv.y);
      vec3 toEye = cameraPosition - (modelMatrix*vec4(position,1.)).xyz;
      vFacadeSurface = vec4(normal.y,position.y,toEye.xz);
      vWallStyle = wallProfile.yzw * vec3(.03125,.03125,1.);
      vParcel = max(0.,-8192.-uv.x);
      vCladding=vec2(0.);
      if(uv.y== -49. && normal.y<-.95){
        vParcel=-2.;
        vFacadeUV=position.xz;
      }else if(uv.y== -50. && abs(normal.y)<.1){
        vParcel=-3.;
        vFacadeUV=vec2(uv.x,position.y);
      }else if(uv.x<=-13. && uv.x>=-14. && uv.y<=-13. && uv.y>=-14.){
        // The low ten bits carry the podium datum in 1/16 metre,
        // independent of the room count in the upper six bits.
        vWallStyle.x=floor(wallProfile.y/1024.);
        vFacadeSurface.y-=(mod(wallProfile.y,1024.)-256.)/16.;
        vCladding=-13.-uv;
        vParcel=-1.;
      }
      vToEye = vec3(dot(toEye.xz,vec2(normal.z,-normal.x)),toEye.y,dot(toEye,normal));`)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${varyings}\n${library}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${surface}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(.78,.295,pane);`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = mix(.028,.36,pane);`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += interior * pane * mix(.046,1.18,uNightFactor);`)
}

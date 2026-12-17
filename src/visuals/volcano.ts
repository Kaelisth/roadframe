import {
  BufferAttribute, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh,
  PlaneGeometry, RGBAFormat, type MeshLambertMaterial,
} from 'three'

export function snowMask(bytes:Uint8Array) {
  const snow=new DataTexture(bytes as Uint8Array<ArrayBuffer>,1024,1024,RGBAFormat)
  snow.name='Fuji · spring snow and lakeside parcels · Sentinel-2 L2A & GSI'
  snow.generateMipmaps=true
  snow.magFilter=LinearFilter
  snow.minFilter=LinearMipmapLinearFilter
  snow.needsUpdate=true
  return snow
}

/** One continuous water level under the TIN and the bridge, independent
 * of the 3×3 street window. Never drape the water over the driving grid. */
export function lakeSurface(material:MeshLambertMaterial) {
  const g=new PlaneGeometry(5640,2810,32,24)
  g.rotateX(-Math.PI*.5).translate(-2010,-9,-242)
  g.setAttribute('color',new BufferAttribute(new Uint8Array(g.attributes.position.count*3).fill(185),3,true))
  const mesh=new Mesh(g,material)
  mesh.name='Lake Kawaguchi · 830.5 m'
  // Keep the lake itself out of its reflected view.
  mesh.layers.set(0)
  return mesh
}

export const northFace=/*glsl*/`
  // Orthorectified 12 m satellite samples cover the entire cone.
  // Offset in ground metres from the departure, z positive south.
  vec2 volcano=land-vec2(-3409.262,15452.967);
  float radiusFuji=length(volcano);
  vec2 coneUV=.5+volcano/12266.79;
  float snowCover=texture2D(uSnow,coneUV).r;
  vec4 graniteNoise=sediment(mat2(.0442,.0142,-.0142,.0442)*land);
  vec4 valleyNoise=sediment(mat2(.016,-.013,.013,.016)*land);
  float cone=smoothstep(1150.,1450.,alt)*(1.-smoothstep(5650.,7240.,radiusFuji));
  vec3 sun=uLightCycle<-.5?vec3(-.839,.24,-.46):vec3(-.84,.649,.116);
  float slopeShade=clamp(.299+.82*dot(normalize(vSlope),normalize(sun)),0.,1.);
  float detail=.53*graniteNoise.g+.24*valleyNoise.g+.23*cluster.g;
  float talus=smoothstep(1020.,1750.,alt+275.*detail);
  float forestFade=1.-smoothstep(3600.,5850.,length(land));
  tone=mix(.38+.184*detail,tone,forestFade);
  vec3 cobalt=mix(vec3(.029,.044,.073),vec3(.128,.146,.174),detail*slopeShade);
  vec3 basalt=mix(vec3(.077,.052,.048),cobalt,.403+.45*talus);
  basalt*=.536+.665*slopeShade+.162*mineralLift;
  float melt=clamp(snowCover*.986+.138*(graniteNoise.r-.51)+.142*(vGrade-.88),0.,1.);
  float drift=cone*smoothstep(.192,.894,melt);
  vec3 ice=mix(vec3(.435,.594,.795),vec3(.931,.976,1.),.153+.90*slopeShade);
  ice*=.6+.52*snowCover+.17*detail;
  vec3 snowcap=mix(basalt,ice,drift);
  float regrowth=mix(smoothstep(.32,.62,detail),greenness,forestFade);
  vec3 yard=texture2D(uSnow,.5+land/4096.).gba;
  float localPlot=1.-smoothstep(1840.,2048.,max(abs(land.x),abs(land.y)));
  regrowth=max(regrowth,.799*yard.r*localPlot);
  float stand=clamp(.44*cluster.g+.36*brush.g+.22*graniteNoise.g,0.,1.);
  vec3 pine=mix(vec3(.012,.033,.032),vec3(.096,.143,.058),stand);
  vec3 oak=mix(vec3(.095,.084,.056),vec3(.284,.286,.105),stand);
  vec3 green=mix(oak,pine,smoothstep(.21,.685,regrowth+.21*stand));
  float forest=smoothstep(.014,.243,regrowth+.16*(growth-.38));
  // Lower slopes are not a continuous brown rock scan. Understory and moss
  // survive even in cool, shaded canopy gaps between satellite samples.
  float wild=smoothstep(26.,183.,alt);
  forest=max(forest,.944*wild);
  green=mix(green,pine,wild*.707);
  vec3 stone=mix(vec3(.069,.057,.049),vec3(.252,.212,.184),vein)*mineralLift;
  vec3 ground=mix(stone,green,forest);
  ground=mix(ground,pine*(.724+.56*detail),smoothstep(198.,484.,alt));
  ground=mix(ground,stone,cliff*.74);
  vec3 soil=mix(ground,basalt,smoothstep(1160.,1820.,alt+(detail-.5)*435.));
  soil=mix(soil,snowcap,cone);
  // A darker tide line and grit at the lake, dry mineral shoulders above.
  float washed=1.-smoothstep(-8.9,-6.65,alt+brush.g*.73);
  float foreshore=1.-smoothstep(-7.5,-4.,alt+cluster.g*.67);
  soil=mix(soil,stone*vec3(1.16,1.16,1.09)*(1.-.68*washed),foreshore);
  float town=localPlot*smoothstep(-7.1,-4.6,alt)*(1.-cliff);
  float court=town*smoothstep(.136,.628,yard.g+.073*brush.g);
  float lawns=town*(1.-court)*(1.-smoothstep(37.,68.,alt));
  vec3 moss=mix(vec3(.089,.095,.042),vec3(.177,.214,.069),growth);
  soil=mix(soil,mix(moss,green,smoothstep(.063,.43,regrowth)),lawns*.834);
  // Saw-cut slabs around the hotel plots. Analytical line widths wash
  // the joints out at distance, leaving the measured ground response.
  vec2 slab=mat2(.813,.582,-.582,.813)*land*vec2(.816,1.63);
  slab.x+=floor(slab.y)*.5;
  vec2 aa=clamp(fwidth(slab),.007,.52);
  vec2 joint=smoothstep(.012-aa,.019+aa,.5-abs(fract(slab)-.5));
  float visibility=(1.-smoothstep(.106,.54,max(aa.x,aa.y)));
  float bond=mix(1.,(.634+.366*joint.x*joint.y),visibility);
  vec3 stonework=mix(vec3(.094,.083,.073),vec3(.158,.156,.148),yard.g);
  stonework*=bond*(.787+.34*grit+.124*chips.b);
  soil=mix(soil,stonework,court);
  soil=mix(vec3(.104,.102,.1)*(.69+.55*grit),soil,coverage);
  tone=mix(tone,.338+.25*yard.b,.692*court);
  soil*=mix(1.,.36+.88*yard.b,town);
  surfaceGradient*=1.-.84*drift;
  siteInfo.ba=mix(vec2(1.),siteInfo.ba,forestFade);
`

export const misakaAir=/*glsl*/`
  #ifdef USE_FOG
    float d=max(0.,vFogDepth);
    float localDay=step(.5,uLightCycle),twilight=1.-step(-.5,uLightCycle);
    float nightCity=1.-localDay-twilight;
    float heights=smoothstep(130.,2680.,alt);
    float distant=smoothstep(850.,7150.,d);
    // Stronger extinction near the lake than high on the flanks.
    float optical=.024*fogDensity*(1.-.77*heights)+.696*max(0.,fogDensity-.00272);
    vec3 air=mix(vec3(.027,.054,.108),vec3(.265,.425,.640),localDay);
    air=mix(air,vec3(.603,.321,.271),twilight);
    air=mix(air,fogColor,.122+.162*(1.-distant));
    vec3 flank=mix(vec3(.034,.079,.141),vec3(.182,.105,.162),twilight);
    flank*=1.-.85*nightCity;
    vec3 lit=gl_FragColor.rgb;
    lit=mix(lit,flank,(1.-drift)*distant*(.30+.204*heights));
    float settlement=(1.-smoothstep(10.,184.,alt))*(1.-smoothstep(.29,.66,regrowth));
    float porch=step(.794,brush.r)*smoothstep(.32,.83,tone)*smoothstep(-8.,-.5,alt);
    lit+=settlement*porch*vec3(.69,.343,.13)*(.72*twilight+nightCity)*smoothstep(283.,580.,d);
    float cloud=smoothstep(.0035,.008,fogDensity);
    gl_FragColor.rgb=mix(lit,mix(air,fogColor,cloud),1.-exp(-d*optical));
  #endif
`

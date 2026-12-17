import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping} from 'three'

import { detailSample } from './finish'

/** One tile of weathered mineral. RG encodes a smoothly varying
 * grain and scree, B gives the edges of fractures and A a dry aggregate.
 * Hash the cells on the torus for a seamless wrap in both directions. */
export function mineral(){
  const n=256,cells=28,data=new Uint8Array(n*n*4)
  const hash=(i:number,j:number,k:number)=>{
    let v=Math.imul(((i+cells)%cells)+39,364479627)^Math.imul((j+cells)%cells+13,682198371)^k
    v=Math.imul(v^(v>>>16),1103515245)
    return ((v^(v>>>13))>>>0)/4294967296
  }
  const samples=new Float32Array(cells*cells*3)
  for(let y=0,i=0;y<cells;y++)for(let x=0;x<cells;x++){
    samples[i++]=.112+.776*hash(x,y,1823)
    samples[i++]=.112+.776*hash(x,y,929123)
    samples[i++]=hash(x,y,44220)
  }
  let seed=0x5e44363
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216
  for(let y=0,k=0;y<n;y++)for(let x=0;x<n;x++){
    const u=x*cells/n,v=y*cells/n,i=u|0,j=v|0
    let near=20,far=20,flint=0
    for(let b=j-1;b<=j+1;b++)for(let a=i-1;a<=i+1;a++){
      const id=((a+cells)%cells+cells*((b+cells)%cells))*3
      const dx=a+samples[id]-u,dz=b+samples[id+1]-v
      const d=dx*dx+dz*dz
      if(d<near){far=near;near=d;flint=samples[id+2]}
      else if(d<far)far=d
    }
    data[k++]=255*random()
    data[k++]=255*flint
    data[k++]=255*Math.min(1,4.5*(Math.sqrt(far)-Math.sqrt(near)))
    data[k++]=255*(.85*random()+.15*flint)
  }
  const tex=new DataTexture(data,n,n)
  tex.name='Rock · fractures and aggregate'
  tex.magFilter=LinearFilter
  tex.minFilter=LinearMipmapLinearFilter
  tex.generateMipmaps=true
  tex.wrapS=tex.wrapT=RepeatWrapping
  tex.needsUpdate=true
  return tex
}

export const deposits=/*glsl*/`
  varying vec4 vHabitat;
  varying float vGrade;
  varying vec3 vSlope;
  uniform sampler2D uStrata,uGrit;
  uniform bool uStrataReady,uGritReady;
  ${detailSample}

  // Project the physical scan onto the three principal planes. Retain a
  // consistent vertical direction on tilted cliffs. Return a world-space
  // gradient, not three interpolated tangent-space normals.
  vec4 bedrock(vec3 p,vec3 w) {
    vec3 x=mineralSample(texture2D(uStrata,p.zy).rgb);
    vec3 z=mineralSample(texture2D(uStrata,p.xy+.5).rgb);
    vec3 y=mineralSample(texture2D(uStrata,p.xz+.31).rgb);
    return w.x*vec4(0.,x.y,x.x,x.z) + w.z*vec4(z.xy,0.,z.z) + w.y*vec4(y.x,0.,y.y,y.z);
  }

  uniform sampler2D uHabitat,uMineral,uSoilShade;
  uniform vec3 uSoilFrame;
  uniform float uLightCycle;
  uniform bool uLandHigh;
  vec4 sediment(vec2 p){return texture2D(uMineral,p/256.);}
`

export const earthColor=/*glsl*/`
  float alt=vHabitat.z;
  vec2 land=vHabitat.xy;
  vec2 surveyUv=.5+asinh(land/480.)/6.48;
  float coverage=smoothstep(1.1,12.,vHabitat.w);
  // Centimetres of warp at road scale, a couple of metres on distant
  // cliffs. It only affects the colour boundary, never the road profile.
  vec4 cluster=sediment(land*.26);
  vec4 brush=sediment(mat2(.64,-.97,.97,.64)*land+alt*.19);
  vec4 siteInfo=texture2D(uHabitat,surveyUv+.0016*(cluster.ra-.5));
  float greenness=clamp(siteInfo.r+(brush.r-.5)*.22+(cluster.a-.5)*.21,0.,1.);
  float tone=siteInfo.g;
  float tilt=1.-vGrade;
  float cliff=smoothstep(.096,.337,tilt+.066*(cluster.a-.5)+.037*(brush.r-.5));
  float rake=alt+land.x*.13-land.y*.077;
  vec2 seam=vec2(land.x*.391+land.y*.856,rake+1.12*cluster.a);
  vec4 facet=sediment(seam*vec2(1.95,4.44)+cluster.ar*1.88);
  vec4 chips=sediment((land+vec2(-.34,.79)*alt)*17.32);
  float fracture=.78*facet.b+.22*chips.b;
  float stratum=fract(rake*.63+facet.r*.155+cluster.r*.349);
  float layerLine=smoothstep(.01,.16,stratum)*(1.-smoothstep(.71,1.,stratum));
  layerLine=mix(layerLine,.815,smoothstep(.17,.77,fwidth(rake)));
  float vein=clamp(.27*facet.g+.29*cluster.g+.175*layerLine+.265*brush.r,0.,1.);
  float nearFacet=1.-smoothstep(.15,.88,fwidth(land.x)+fwidth(land.y)+fwidth(alt));
  float growth=clamp(brush.g*.5+brush.r*.29+chips.g*.21,0.,1.);
  float mineralLift=(.21*fracture+.788)*(.81+.236*vein+.116*facet.r);
  vec3 surfaceGradient=vec3(0.);
  float reliefTone=1.;
  if(uStrataReady){
    vec3 w=vSlope*vSlope;
    w=w*w;
    w/=max(.0001,w.x+w.y+w.z);
    vec3 base=vec3(land.x,rake,land.y);
    // Separate geological beds and metre-scale fractures. Skew one
    // chart so the repetition periods do not share an axis.
    vec3 axis=base/vec3(53.44,31.6,43.22)+.048*(cluster.rga-.5);
    vec4 ledge=bedrock(axis,w);
    vec3 second=(base+vec3(.284*base.z,.146*base.x,-.27*base.x))/vec3(11.46,8.14,10.63);
    vec4 veins=bedrock(second,w);
    float detailFade=1.-smoothstep(.42,2.6,fwidth(alt)+length(fwidth(land)));
    vec4 grain=ledge*.874+veins*(.86*detailFade);
    reliefTone=clamp(1.+grain.w*2.61,.25,1.68);
    surfaceGradient=grain.xyz*cliff*.76;
    mineralLift=mix(mineralLift,.955*reliefTone,.94);
    vein=mix(vein,.185+.36*brush.g+.282*cluster.g+.166*mineralLift,.83);
  }
  float grit=chips.a*.2+chips.g*.41+chips.b*.39;
  float lake=0.;
  #ifdef COLORADO
    // Alternating red beds and pale caprock. Horizontal bands follow
    // *elevation*, not view distance or the angle of the slope.
    vec4 talus=sediment(mat2(.033,-.041,.041,.033)*land);
    float heightBand=alt+land.x*.0038+land.y*.002+7.6*cluster.a+15.*talus.g;
    float shelf=smoothstep(.27,.73,heightBand/448.);
    float sandstone=smoothstep(.18,.53,tilt+.1*(cluster.r-.5));
    float tier=.5+.128*sin(.147*heightBand)+.069*sin(.47*heightBand+.34)+.18*vein+.26*talus.b;
    float brow=smoothstep(351.,406.,heightBand);
    vec3 red=mix(vec3(.19,.037,.015),vec3(.394,.116,.051),tier);
    vec3 stone=mix(red,vec3(.55,.212,.098),.285*brow+.175*tier-.215*sandstone);
    float localTone=clamp(growth*.54+.22*cluster.g+tone*.34+talus.g*.19-.16,0.,1.);
    vec3 dry=mix(vec3(.178,.059,.024),vec3(.601,.267,.117),localTone);
    vec3 saltbush=mix(vec3(.081,.062,.025),vec3(.284,.224,.109),vein);
    // Vegetation and albedo from the aerial transect stay readable
    // beyond the physical shrubs. Break up the distant sandstone flats.
    float thicket=greenness+.36*(brush.g-.5)+.24*(talus.g-.5)-.25*(tone-.38);
    vec3 steppe=mix(dry,saltbush,smoothstep(.18,.56,thicket));
    steppe*=.76+.34*cluster.b+.304*(talus.g-.5)+.15*brush.g;
    vec3 soil=mix(steppe,stone*mineralLift,max(shelf*.95,sandstone));
    soil=mix(vec3(.388,.196,.113)*(.63+.68*grit),soil,coverage);
  #elif defined(PACIFIC)
    // The same coast has yellow grass, dense chaparral, sheltered
    // dark groves and bare granite/brown sandstone facing the sea.
    vec3 meadow=mix(vec3(.174,.112,.051),vec3(.52,.383,.177),growth);
    vec3 scrub=mix(vec3(.056,.065,.027),vec3(.216,.23,.098),growth);
    vec3 turf=mix(meadow,scrub,smoothstep(.08,.64,greenness));
    turf=mix(turf,vec3(.033,.075,.048)*(.57+growth),smoothstep(.56,.93,greenness));
    vec3 stone=mix(vec3(.117,.087,.067),vec3(.378,.324,.266),vein)*mineralLift;
    float rock=cliff*(1.-smoothstep(.26,.92,greenness)*.81);
    vec3 soil=mix(turf,stone,rock);
    soil=mix(stone*vec3(.73,.766,.79),soil,smoothstep(4.,14.,alt+cluster.r*4.));
    vec3 shoulder=mix(vec3(.126,.094,.058),vec3(.429,.334,.206),grit);
    soil=mix(shoulder,soil,coverage);
  #else
    // Measured near-IR differentiates late autumn broadleaf stands
    // and deep evergreen valleys. Retain warm ochre on exposed bedrock.
    vec3 copper=mix(vec3(.102,.043,.024),vec3(.388,.171,.039),growth);
    vec3 straw=mix(vec3(.141,.102,.028),vec3(.427,.308,.078),growth);
    vec3 conifer=mix(vec3(.017,.039,.026),vec3(.099,.149,.059),growth);
    vec3 canopy=mix(copper,straw,smoothstep(.29,.53,greenness));
    canopy=mix(canopy,conifer,smoothstep(.41,.74,greenness));
    vec3 stone=mix(vec3(.034,.037,.041),vec3(.233,.181,.125),vein)*mineralLift;
    vec3 soil=mix(vec3(.062,.048,.026),canopy,coverage);
    soil=mix(soil,stone,smoothstep(.216,.57,tilt)*.84);
    soil=mix(soil,vec3(.49,.53,.49),smoothstep(1160.,1330.,alt+47.*brush.g)*smoothstep(.42,.91,vGrade));
    lake=(1.-smoothstep(.008,.086,tone+siteInfo.r))*(1.-smoothstep(1.,30.,abs(alt-170.)));
  #endif
  float shade=clamp(.24+1.48*tone,.31,1.42);
  soil*=mix(1.,shade,coverage)*(.677+.31*grit+.22*brush.r);
  float reliefBump=0.;
  if(uGritReady){
    vec2 fine=mat2(.857,-.514,.514,.857)*land*.285;
    vec3 dust=mineralSample(texture2D(uGrit,land*.108).rgb);
    vec3 gravel=mineralSample(texture2D(uGrit,fine).rgb);
    float weight=1.-.75*cliff;
    soil*=clamp(1.+(dust.z*1.74+gravel.z*2.53)*weight,.35,1.71);
    surfaceGradient+=vec3(.857*gravel.x-.514*gravel.y,0.,.514*gravel.x+.857*gravel.y)*1.14*weight;
  }
  if(uLandHigh) {
    vec4 small=sediment((land+vec2(.13,-.43)*alt)*104.);
    // Pebbles and sandstone break up the verge without adding one mesh
    // per aggregate. Use prefiltered noise so this effect tends to zero.
    float rough=(.62*small.g+.38*small.b);
    soil*=.928+.116*rough+.031*small.r;
    reliefBump=nearFacet*(.0021*rough+.013*grit+.028*cliff*mineralLift+.011*brush.g);
  }
  soil=mix(soil,vec3(.024,.139,.197)*(.9+.24*cluster.g),lake);
  #ifdef COLORADO
    diffuseColor.rgb*=soil;
  #else
    diffuseColor.rgb*=soil*mix(.57,1.,smoothstep(1.5,7.3,vHabitat.w));
  #endif
  if(uSoilFrame.z>0.){
    vec2 footprint=(land-uSoilFrame.xy)*uSoilFrame.z;
    float d=max(abs(footprint.x),abs(footprint.y));
    float shade=texture2D(uSoilShade,.5+footprint).r*(1.-smoothstep(.395,.499,d));
    diffuseColor.rgb*=vec3(1.)-shade*vec3(.94,.899,.805);
  }
  float openSky=uLightCycle>.5?siteInfo.b:(uLightCycle<-.5?siteInfo.a:1.);
`

export const earthRelief=/*glsl*/`
  vec3 du=-dFdx(vViewPosition),dv=-dFdy(vViewPosition);
  vec3 rU=cross(dv,normal),rV=cross(normal,du);
  float det=dot(du,rU);
  vec3 slope=dFdx(reliefBump)*rU+dFdy(reliefBump)*rV;
  vec3 strength=mat3(viewMatrix)*surfaceGradient;
  strength-=dot(normal,strength)*normal;
  normal=normalize(normal+strength-sign(det)*slope/max(abs(det),.00001));
`

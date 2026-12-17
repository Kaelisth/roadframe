import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping} from 'three'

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
  uniform sampler2D uHabitat,uMineral;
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
  float mineralLift=(.53*fracture+.468)*(.69+.38*vein+.19*facet.r);
  float grit=chips.a*.2+chips.g*.41+chips.b*.39;
  float lake=0.;
  #ifdef PACIFIC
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
  if(uLandHigh) {
    vec4 small=sediment((land+vec2(.13,-.43)*alt)*104.);
    // Pebbles and sandstone break up the verge without adding one mesh
    // per aggregate. Use prefiltered noise so this effect tends to zero.
    float rough=(.62*small.g+.38*small.b);
    soil*=.72+.44*rough+.128*small.r;
    reliefBump=nearFacet*(.0046*rough+.024*grit+.093*cliff*mineralLift+.023*brush.g);
  }
  soil=mix(soil,vec3(.024,.139,.197)*(.9+.24*cluster.g),lake);
  diffuseColor.rgb*=soil*mix(.57,1.,smoothstep(1.5,7.3,vHabitat.w));
  float openSky=uLightCycle>.5?siteInfo.b:(uLightCycle<-.5?siteInfo.a:1.);
`

export const earthRelief=/*glsl*/`
  vec3 du=-dFdx(vViewPosition),dv=-dFdy(vViewPosition);
  vec3 rU=cross(dv,normal),rV=cross(normal,du);
  float det=dot(du,rU);
  vec3 slope=dFdx(reliefBump)*rU+dFdy(reliefBump)*rV;
  normal=normalize(normal-sign(det)*slope/max(abs(det),.00001));
`

import { Color, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4, type BufferGeometry, type Group } from 'three'
import { pageMesh } from '../pages'
import { composeAtmosphere,type WeatherKind,type LightingPreset } from '../atmosphere'
import { detailSample,finish } from '../finish'
import { CloudShadow, uplight } from '../march'
import granite from '../../data/scans/granite.jpg'
import { landCell } from './survey'

export const northernDepth=/*glsl*/`
  // Keep true projected bearings and homogeneous W for texture gradients.
  // Fit the outer contour into the same depth interval as the harbour.
  vec4 horizonDepth(vec3 p){
    float d=length(p);
    float r=max(0.,d-560.);
    float contraction=min(1.,(560.+1000.*r/(r+1200.))/max(.01,d));
    vec4 clip=projectionMatrix*vec4(p,1.);
    clip.z+=projectionMatrix[3][2]*(1./max(.00001,contraction)-1.);
    return clip;
  }
`

export const rockyWeather=/*glsl*/`
  uniform vec3 mist,sun;
  uniform float storm,night,dusk;
  uniform bool high;
  float grit(vec2 p){
    vec3 q=fract(p.xyx*vec3(.14289,.1031,.0817));
    q+=dot(q,q.zxy+32.81);
    return fract((q.x+q.y)*q.z);
  }
  float grain(vec2 p){
    vec2 a=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(grit(a),grit(a+vec2(1.,0.)),f.x),
      mix(grit(a+vec2(0.,1.)),grit(a+1.),f.x),f.y);
  }
  vec3 air(vec3 sampleLight,float d,float alt,vec3 ray){
    float aerosol=smoothstep(0.,1.,storm);
    float sea=exp(-.00131*max(alt,0.));
    float depth=d*(.000039+.000055*sea+.00037*storm);
    vec3 t=exp(-vec3(1.085,1.,.91)*depth);
    vec3 haze=mix(mist,mist*vec3(.71,.897,1.138),.57*(1.-dusk)*(1.-aerosol));
    float glow=pow(clamp(dot(-ray,sun),0.,1.),12.)*(1.-aerosol);
    haze+=glow*(vec3(.18,.131,.11)+dusk*vec3(.64,.19,.03))*(1.-.91*night);
    return mix(mist,haze+(sampleLight-haze)*t,(1.-smoothstep(22200.,34000.,d)));
  }
`

export const coastVertex=/*glsl*/`
  #include <common>
  #include <shadowmap_pars_vertex>
`
export const coastFragment=/*glsl*/`
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
`
export const shadowLookup=(up:string)=>/*glsl*/`
    vec3 transformedNormal=mat3(viewMatrix)*${up};
    vec4 worldPosition=vec4(world,1.);
    #include <shadowmap_vertex>
`

export function lightField(shadow:CloudShadow,sun:Vector3,shade:import('../soilShade').SoilShade){
  const {uHumidity,uCloudBase,uLightSlope}=shadow
  const uniforms={vessel:{value:new Vector4()},shadeMap:shade.map,shadeFrame:shade.frame,sun:{value:sun},mist:{value:new Color()},high:{value:true},
    storm:{value:0},night:{value:0},dusk:{value:0},uHumidity,uCloudBase,uLightSlope}
  let key=''
  return {uniforms,update(preset:LightingPreset,weather:WeatherKind,high:boolean){
    uniforms.high.value=high
    if(key===preset+weather)return
    key=preset+weather
    const p=composeAtmosphere(preset,weather)
    uniforms.mist.value.setHex(weather==='clear'?
      (preset==='day'?0xbdd6e4:preset==='night'?0x203355:0xf5ad8b):p.background)
    uniforms.night.value=Number(preset==='night')
    uniforms.dusk.value=Number(preset==='dusk')
    uniforms.storm.value=weather==='fog'?27:weather==='rain'?1:0
  }}
}
export type Lighting=ReturnType<typeof lightField>

const vertexShader=/*glsl*/`
  ${coastVertex}
  attribute vec4 habitat;
  varying vec3 chart,up,ray;
  varying vec4 cover;
  ${northernDepth}
  void main(){
    cover=habitat;
    up=normal;
    chart=position;
    vec3 world=(modelMatrix*vec4(position,1.)).xyz;
    vec2 planar=world.xz-cameraPosition.xz;
    world.y+=min(position.y,0.)*1.48-dot(planar,planar)/12742000.;
    ${shadowLookup('normal')}
    ray=cameraPosition-world;
    gl_Position=horizonDepth(-mat3(viewMatrix)*ray);
  }
`

const fragmentShader=/*glsl*/`
  varying vec3 chart,up,ray;
  varying vec4 cover;
  ${coastFragment}
  uniform sampler2D shadeMap;
  uniform vec3 shadeFrame;
  uniform sampler2D stone;
  uniform bool detailReady;
  ${rockyWeather}
  ${detailSample}
  ${uplight}
  void main(){
    // The reflected eye lies below sea level, so clip submerged shore
    // faces in the water pass rather than reflecting the entire seabed.
    if(cameraPosition.y<-.05&&chart.y<.006)discard;
    float d=length(ray),h=chart.y;
    vec2 p=chart.xz;
    vec3 eye=ray/d;
    vec3 flatN=normalize(cross(dFdx(chart),dFdy(chart)));
    if(flatN.y<0.)flatN=-flatN;
    float near=1.-smoothstep(71.,570.,d);
    vec3 n=normalize(mix(up,flatN,.391-.196*near));
    float cliff=smoothstep(.06,.48,1.-n.y);
    float crag=grain(p*.0077);
    float patchy=grain(p*.113+crag*.32);
    float fleck=grain(p*.72+patchy*.28);
    float warp=crag+.39*patchy+.213*fleck-.806;
    float mineral=.0;
    vec2 slope=vec2(.0);
    if(near>.0&&high&&detailReady){
      // A separate rock projection follows steep, glacially scoured
      // slopes. The scan supplies slopes and luminance, not a billboard.
      vec2 q=chart.xz+vec2(.493,-.703)*chart.y;
      vec3 a=mineralSample(texture2D(stone,q*.145).rgb);
      vec3 b=mineralSample(texture2D(stone,mat2(.328,.946,-.946,.328)*q*.708).rgb);
      mineral=clamp(2.37*a.z+1.43*b.z,-.53,.71)*near;
      slope=near*(a.xy+.76*b.xy);
    }
    float moss=smoothstep(.18,.844,cover.r+.318*warp+.124*(fleck-.5)+.175*mineral-.636*cliff);
    float forest=min(smoothstep(.13,.739,cover.b+.167*warp),moss);
    float gravel=cover.a*(1.-cliff);
    float vein=grain(vec2(p.x*.76+p.y*.33,p.y*.164+h*.48)+warp*.161);
    vec3 stoneBase=mix(vec3(.103,.113,.117),vec3(.349,.315,.281),
       clamp(.154+cover.g+warp*.27+.28*(vein-.5),0.,1.));
    float wash=smoothstep(.45,.94,vein)*smoothstep(.41,.75,patchy);
    stoneBase+=vec3(.116,.119,.106)*wash;
    stoneBase*=.927+mineral+.27*(fleck-.5);
    float hollows=smoothstep(.0,.46,cover.b);
    vec3 grass=mix(vec3(.164,.192,.061),vec3(.057,.098,.032),
      smoothstep(.134,.82,patchy*.787+.39*cover.r-.11));
    grass=mix(grass,vec3(.314,.242,.079),smoothstep(.40,.89,warp+fleck*.52)*.74);
    grass*=.786+.32*cover.g+.421*(fleck-.42)+.47*mineral;
    vec3 conifers=vec3(.034,.089,.053)*(.723+.623*patchy);
    grass=mix(grass,conifers,forest*.95)*(1.-.21*hollows);
    vec3 diffuse=mix(stoneBase,grass,moss);
    diffuse=mix(diffuse,vec3(.149,.147,.14)*(.93+.68*mineral+.213*warp),gravel);
    float spray=1.-smoothstep(.51,2.25,h+warp*.66);
    float kelp=1.-smoothstep(.12,.85,h+warp*.24);
    diffuse*=mix(vec3(1.),vec3(.37,.286,.239),spray);
    diffuse=mix(diffuse,vec3(.032,.033,.022)*(.787+.72*fleck),kelp*.75);
    if(h>390.){
      float cap=smoothstep(675.,862.,h+warp*199.+71.*(1.-n.z)-284.*cliff);
      diffuse=mix(diffuse,vec3(.843,.873,.936),cap);
    }
    float sunny=1.-smoothstep(.0,1.55,storm);
    n=normalize(n+vec3(slope.x,0.,slope.y)*mix(.553,.179,moss));
    float incidence=max(0.,dot(n,sun));
    float shade=cloudShadow(mat3(viewMatrix)*ray);
    float shadow=getShadowMask();
    float contact=1.;
    if(high&&shadeFrame.z>0.) {
      vec2 q=(chart.xz-shadeFrame.xy)*shadeFrame.z;
      float extent=max(abs(q.x),abs(q.y));
      contact=1.-texture2D(shadeMap,q+.5).r*(1.-smoothstep(.386,.498,extent));
    }
    vec3 sky=mix(vec3(.389,.582,.849),vec3(.43,.391,.477),dusk);
    sky=mix(sky,vec3(.151,.272,.501),night);
    vec3 key=mix(vec3(1.225,1.116,.931),vec3(2.27,1.13,.502),dusk);
    key=mix(key,vec3(.245,.458,.683),night);
    float occlusion=.68+.32*max(.0,n.y);
    vec3 light=sky*occlusion*(.73+.17*sunny)+key*incidence*shadow*(1.-.88*shade)*(.26+.74*sunny);
    vec3 col=diffuse*light*contact*(1.-night*.52);
    float spec=pow(max(0.,dot(n,normalize(eye+sun))),54.);
    col+=key*spec*shadow*(.022+.122*spray)*sunny;
    col*=1.-.32*clamp(storm,0.,1.);
    gl_FragColor=vec4(air(col,d,h,eye),1.);
  }
`

export function skerries(root:Group,g:BufferGeometry,light:Lighting) {
  const detail=finish(granite,'Atlantic · coastal granite')
  const material=new ShaderMaterial({
    lights:true,
    uniforms:{...UniformsUtils.clone(UniformsLib.lights),...light.uniforms,stone:detail.map,detailReady:detail.ready},
    vertexShader,fragmentShader,
  })
  const land=new Mesh(g,material)
  land.receiveShadow=true
  land.name='Hustadvika · Kartverket 1 / 8 / 32 m'
  land.layers.enable(1)
  pageMesh(land,landCell,Infinity,Infinity,true)
  root.add(land)
  return {
    update(high:boolean){detail.enable(high)},
    dispose(){land.removeFromParent();g.dispose();material.dispose();detail.dispose()},
  }
}

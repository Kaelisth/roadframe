import { volumeGLSL } from './cumulus'
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three'

/** A periodic scalar field. The weather shader advects and re-samples it at
 * different scales; the mip chain filters the thin layers near the horizon. */
export function turbulence() {
  const n=128
  let state=2026
  const bytes=Uint8Array.from({length:n*n},()=>{
    state^=state<<13
    state^=state>>>17
    state^=state<<5
    return state&255
  })
  const t=new DataTexture(bytes,n,n,RedFormat)
  t.name='Cloud turbulence'
  t.wrapS=t.wrapT=RepeatWrapping
  t.minFilter=LinearMipmapLinearFilter
  t.magFilter=LinearFilter
  t.generateMipmaps=true
  t.needsUpdate=true
  return t
}

export const cloudsGLSL=/*glsl*/`
  uniform sampler2D airField;
  uniform float clock,cloudStrength;
  uniform bool detailed;
  float billow(vec2 p) {
    return texture2D(airField,(p+.5)/128.).r;
  }
  float cell(vec2 p) {
    mat2 m=mat2(1.65,-1.21,1.21,1.65);
    float sum=billow(p)*.46;
    p=m*p;
    sum+=billow(p)*.256;
    p=m*p;
    sum+=billow(p)*.146;
    p=m*p;
    sum+=billow(p)*.084;
    return sum+.054*billow(m*p);
  }
  ${volumeGLSL}
  vec3 cloudLightField(vec3 ray, vec3 sky, vec3 sunlight, float angle, out float cover) {
    float h=max(.001,ray.y);
    float volume=detailed?massMix*(1.-smoothstep(.6,.961,overcast)):0.;
    vec3 layer=sky;
    float solid=0.;
    if(volume>.002 && h>.017) {
      layer=cumulus(ray,sky,angle,solid);
      if(volume>=.999){cover=solid;return layer;}
    }
    // Two height planes with different wind. Stretch the wispy upper
    // layer along the prevailing wind, and shade the denser cloud below.
    vec2 uv=ray.xz/(h+.055);
    vec2 drift=vec2(-.013,.005)*clock;
    vec2 p=uv*vec2(1.92,2.85)+drift+5.37;
    vec2 low=p+1.84*vec2(billow(p*.47),billow(p*.61+3.1));
    float mass=cell(low);
    float air=1.-overcast;
    float base=.285+.227*air;
    vec3 sun=normalize(sunVector);
    vec2 slope=normalize(sun.xz+.0001);
    float detail=0.;
    float rim=0.;
    if(detailed) {
      // Sample a short distance towards the sun to distinguish a lit
      // edge from a core in shadow. Fine erosion breaks up the silhouette.
      float top=cell(low+vec2(.23)*slope-.073*uv*sun.y);
      detail=billow(low*28.+drift*.8)*.63+billow(low*61.)*.37-.5;
      mass+=detail*.091;
      rim=clamp(.37+(mass-top)*2.3 + detail*.35,0.,1.);
      vec2 streams=uv*vec2(1.33,6.8)+drift*2.26;
      float veil=smoothstep(.47,.77,cell(streams+mass*2.7));
      sky=mix(sky,cloudLight*(.89+.35*angle),veil*.29*smoothstep(.02,.27,h));
    } else rim=.52;
    cover=smoothstep(base,base+.216,mass)*smoothstep(.014,.14,h);
    vec3 lowColor=mix(vec3(.42,.56,.76),vec3(.42,.225,.28),dusk);
    lowColor=mix(lowColor,vec3(.018,.031,.076),night);
    vec3 cool=mix(cloudLight*.52,lowColor,.63);
    float through=smoothstep(base+.015,base+.23,mass);
    vec3 cloud=mix(cool,cloudLight*(1.23+.32*detail),rim*.84+(1.-through)*.16);
    float forward=pow(angle,5.)+pow(angle,37.)*.92;
    cloud+=sunlight*((1.-through)*.34+rim*.76)*forward*air*(1.-night);
    cloud+=night*vec3(.052,.088,.152)*forward*(.75+rim);
    vec3 flatSky=mix(sky,cloud,cover*(.82+.14*overcast));
    cover=mix(cover,solid,volume);
    return mix(flatSky,layer,volume);
  }
  vec3 cloudscape(vec3 ray,vec3 sky,vec3 sunlight,float angle,out float cover){
    if(cloudStrength<.001){cover=0.;return sky;}
    vec3 tinted=cloudLightField(ray,sky,sunlight,angle,cover);
    cover*=cloudStrength;
    return mix(sky,tinted,cloudStrength);
  }`

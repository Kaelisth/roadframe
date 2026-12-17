import {
  BackSide, Color, Mesh, MeshLambertMaterial, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4,
} from 'three'
import { turbulence, cloudsGLSL } from './clouds'
import type { GroundLight } from './groundLight'
import type { LightingPreset, WeatherKind } from './atmosphere'

const zenith = { night: 0x08122e, dusk: 0x343f74, day: 0x347db7 }
const upperAir = { night: 0x223e68, dusk: 0xc58080, day: 0x9ecbec }
const clouds = { night: 0x405278, dusk: 0xe6a582, day: 0xf7faff }

const noise = /* glsl */ `
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
  q += dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
float valueNoise(vec2 p) {
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),
    mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
}`

/** The sky is rendered in the same linear light as the city and converges
 * exactly to the active fog colour on the horizon. */
export class CitySky {
  private readonly uniforms = {
    horizon:{value:new Color()}, topSky:{value:new Color()}, middleSky:{value:new Color()},
    cloudLight:{value:new Color()}, sunVector:{value:new Vector3()},
    airField:{value:turbulence()}, clock:{value:0}, detailed:{value:true},
    night:{value:1}, dusk:{value:0}, overcast:{value:0},
  }
  readonly mesh = new Mesh(new SphereGeometry(1600,32,16), new ShaderMaterial({
    side:BackSide, depthWrite:false,
    uniforms:this.uniforms,
    vertexShader: /* glsl */ `
      varying vec3 direction;
      void main(){
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        gl_Position.z=gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 horizon, topSky, middleSky, cloudLight, sunVector;
      uniform float night, dusk, overcast;
      varying vec3 direction;
      ${noise}
      ${cloudsGLSL}
      void main() {
        vec3 d = normalize(direction);
        float h = max(0.,d.y);
        vec3 sky = mix(horizon, middleSky, smoothstep(0.,.235,h));
        sky = mix(sky, topSky, smoothstep(.17,.89,h));
        float angle = max(0.,dot(d,sunVector));
        vec3 solar = mix(vec3(1.,.82,.63),vec3(1.,.39,.12),dusk);
        float scattering = (pow(angle,7.)*.21 + pow(angle,48.)*.46) * (1.-night);
        sky += solar * scattering * (1.+dusk);
        float cover=0.;
        if (d.y>.006) sky=cloudscape(d,sky,solar,angle,cover);
        if (night>.9 && h>.08) {
          vec2 star = d.xz/(h+.5)*370.;
          float seed=hash21(floor(star));
          float point=1.-smoothstep(.04,.36,length(fract(star)-.5));
          sky += .30*point*step(.997,seed)*smoothstep(.08,.4,h)*(1.-cover);
        }
        vec3 sunColor = mix(10.*solar,vec3(1.3,1.7,2.6),night);
        if (night>.9) {
          vec2 disk=vec2(dot(d,cross(sunVector,vec3(0.,1.,0.))),d.y-sunVector.y)*81.;
          float maria=.71+.27*billow(disk*5.);
          sunColor*=maria*smoothstep(-1.11,.0,disk.x);
          sky+=vec3(.064,.138,.271)*pow(angle,340.)*(1.-.76*cover);
        }
        sky += sunColor * smoothstep(.999774,.99985,angle) * (1.-.96*cover);
        sky += solar*(1.-night)*(.14+.45*dusk)*pow(angle,170.)*(1.-cover);
        sky = mix(sky,horizon,overcast*.67);
        gl_FragColor=vec4(mix(horizon,sky,smoothstep(.0,.054,h)),1.);
      }`,
  }))

  constructor() {
    this.mesh.name='Atmospheric dome'
    this.mesh.layers.enable(1)
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=8
  }

  set(preset: LightingPreset, weather: WeatherKind, horizon: Color, sun: Vector3) {
    const u = this.uniforms
    u.horizon.value.copy(horizon)
    u.topSky.value.setHex(zenith[preset])
    u.middleSky.value.setHex(upperAir[preset])
    u.cloudLight.value.setHex(clouds[preset])
    u.sunVector.value.copy(sun).normalize()
    u.night.value = Number(preset === 'night')
    u.dusk.value = Number(preset === 'dusk')
    u.overcast.value = weather === 'fog' ? 1 : weather === 'rain' ? .78 : 0
  }

  advance(dt:number,high:boolean) {
    this.uniforms.clock.value+=Math.max(0,Math.min(.1,dt))
    this.uniforms.detailed.value=high
  }

  dispose() {
    this.uniforms.airField.value.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

/** Paved plazas and side streets between the metric road strips. */
export function groundFinish(light: GroundLight) {
  const material = new MeshLambertMaterial()
  const offset = new Vector2(), basin = new Vector4()
  material.onBeforeCompile = shader => {
    shader.uniforms.uFloorOffset = {value:offset}
    shader.uniforms.uBasin = {value:basin}
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPaving; uniform vec2 uFloorOffset;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaving = (modelMatrix*vec4(position,1.)).xz+uFloorOffset;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPaving;
        uniform vec2 uFloorOffset;
        uniform vec4 uBasin;
        ${noise}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uBasin.w>.5) {
          ivec2 tileId=ivec2(floor((vPaving-uFloorOffset-uBasin.xy)*uBasin.z));
          if (all(greaterThanEqual(tileId,ivec2(0))) && all(lessThan(tileId,ivec2(3)))) {
            int bit=tileId.x+tileId.y*3;
            if ((int(uBasin.w)&(1<<bit))!=0) discard;
          }
        }
        vec2 tile = vPaving / vec2(1.12,.56);
        tile.x += .5*mod(floor(tile.y),2.);
        vec2 aa = fwidth(tile);
        vec2 edge = abs(fract(tile+.5)-.5);
        vec2 grout = smoothstep(vec2(.005)-aa*.5,vec2(.014)+aa*.5,edge);
        float detail = 1.-smoothstep(.13,.94,max(aa.x,aa.y));
        float paver = (.89+.19*hash21(floor(tile)))*mix(.6,1.,grout.x*grout.y);
        float variation = valueNoise(vPaving*.19)*.21 + .79;
        diffuseColor.rgb *= mix(1.,paver,detail) * variation;`)
    light.apply(shader,'1.')
  }
  return {material, offset, basin}
}

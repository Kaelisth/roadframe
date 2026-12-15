import {
  BackSide, Color, Mesh, MeshLambertMaterial, ShaderMaterial, SphereGeometry, Vector2, Vector3,
} from 'three'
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
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 horizon, topSky, middleSky, cloudLight, sunVector;
      uniform float night, dusk, overcast;
      varying vec3 direction;
      ${noise}
      void main() {
        vec3 d = normalize(direction);
        float h = max(0.,d.y);
        vec3 sky = mix(horizon, middleSky, smoothstep(0.,.235,h));
        sky = mix(sky, topSky, smoothstep(.17,.89,h));
        float angle = max(0.,dot(d,sunVector));
        vec3 solar = mix(vec3(1.,.82,.63),vec3(1.,.39,.12),dusk);
        float scattering = (pow(angle,7.)*.21 + pow(angle,48.)*.46) * (1.-night);
        sky += solar * scattering * (1.+dusk);
        vec2 cloudUV = d.xz/(.14+h)*vec2(1.1,2.6)+8.3;
        float mass = .56*valueNoise(cloudUV)+.27*valueNoise(cloudUV*2.07)
          +.12*valueNoise(cloudUV*4.16)+.05*valueNoise(cloudUV*8.43);
        float cover = smoothstep(.51-overcast*.18,.76,mass);
        vec3 silver = cloudLight*(.55+mass*.55+pow(angle,5.)*.75);
        sky = mix(sky, silver, cover*.68*smoothstep(.015,.24,h));
        if (night>.9 && h>.08) {
          vec2 star = d.xz/(h+.5)*370.;
          float seed=hash21(floor(star));
          float point=1.-smoothstep(.04,.36,length(fract(star)-.5));
          sky += .30*point*step(.997,seed)*smoothstep(.08,.4,h)*(1.-cover);
        }
        vec3 sunColor = mix(10.*solar,vec3(1.3,1.7,2.6),night);
        sky += sunColor * smoothstep(.99972,.99984,angle) * (1.-.88*cover);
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

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

/** Paved plazas and side streets between the metric road strips. */
export function groundFinish(light: GroundLight) {
  const material = new MeshLambertMaterial()
  const offset = new Vector2()
  material.onBeforeCompile = shader => {
    shader.uniforms.uFloorOffset = {value:offset}
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPaving; uniform vec2 uFloorOffset;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaving = (modelMatrix*vec4(position,1.)).xz+uFloorOffset;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPaving;
        ${noise}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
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
  return {material, offset}
}

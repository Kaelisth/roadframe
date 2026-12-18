import {
  BackSide, Color, Mesh, MeshLambertMaterial, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4,
} from 'three'
import galaxy from '../data/sky/milky-way.webp'
import valleyLand from '../data/city/shibuya-basin.webp'
import albedo from '../data/sky/maria.webp'
import { stationHaze } from './aerial'
import { finish } from './finish'
import { stellarField,toHorizon } from './observatory'
import { SkyTransport } from './march'
import { aurora } from './aurora'
import { CloudVolume } from './cloudVolume'
import { turbulence, cloudsGLSL } from './clouds'
import type { GroundLight } from './groundLight'
import type { LightingPreset, WeatherKind } from './atmosphere'

const zenith = { night: 0x08122e, dusk: 0x343f74, day: 0x165b9d }
const upperAir = { night: 0x223e68, dusk: 0xc58080, day: 0x5d9ed6 }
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
  private latitude=35.66
  readonly vapour=new CloudVolume()
  readonly transport=new SkyTransport()
  private readonly galaxy=finish(galaxy,'Milky Way · equatorial radiance',2)
  private readonly lunar=finish(albedo,'Lunar maria · near side')
  private readonly uniforms = {
    ...this.transport.uniforms,
    skyEye:this.vapour.uniforms.skyEye,glide:this.vapour.uniforms.glide,massMix:{value:0},
    uGalaxy:this.galaxy.map,uMilky:this.galaxy.ready,
    uLunar:this.lunar.map,uMoon:this.lunar.ready,
    cloudStrength:{value:1},uHorizon:{value:toHorizon(35.66,21.35)},boreal:{value:false},uDark:{value:0},uPixelScale:{value:1},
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
      uniform float night, dusk, overcast,uDark;
      uniform mat3 uHorizon;
      uniform sampler2D uGalaxy,uLunar;
      uniform bool uMilky,uMoon;
      varying vec3 direction;
      ${noise}
      ${cloudsGLSL}
      ${aurora}
      void main() {
        vec3 d = normalize(direction);
        float h = max(0.,d.y);
        vec3 sky = mix(horizon, middleSky, smoothstep(0.,.235,h));
        sky = mix(sky, topSky, smoothstep(.17,.89,h));
        if(dusk+night<.5){
          sky=mix(horizon,middleSky,1.-exp(-h*9.74));
          sky=mix(sky,topSky,smoothstep(.075,.759,h));
        }
        sky*=1.-.49*night*uDark*smoothstep(.0,.22,h);
        float angle = clamp(dot(d,sunVector),0.,1.);
        vec3 solar = mix(vec3(1.,.82,.63),vec3(1.,.39,.12),dusk);
        float scattering = (pow(angle,7.)*.21 + pow(angle,48.)*.46) * (1.-night);
        sky += solar * scattering * (1.+dusk);
        float cover=0.;
        if (d.y>.006) sky=cloudscape(d,sky,solar,angle,cover);
        if(night>.9&&uMilky&&h>.003) {
          vec3 p=transpose(uHorizon)*d;
          vec2 uv=vec2(.5-atan(p.y,p.x)*.159154943,.5+asin(clamp(p.z,-1.,1.))*.318309886);
          vec2 du=dFdx(uv),dv=dFdy(uv);
          du.x-=floor(du.x+.5);dv.x-=floor(dv.x+.5);
          float light=textureGrad(uGalaxy,uv,du,dv).r;
          float glow=smoothstep(.038,.267,h)*(1.-cover)*(1.-overcast);
          vec3 milk=mix(vec3(.061,.109,.22),vec3(.251,.218,.203),light);
          float grit=.61+.53*billow(uv*vec2(3916.,2096.))+.29*billow(uv*vec2(8532.,4401.));
          sky+=milk*glow*light*light*(.086+.69*uDark)*grit;
        }else if (night>.9 && h>.08) {
          vec2 star = d.xz/(h+.5)*370.;
          float seed=hash21(floor(star));
          float point=1.-smoothstep(.04,.36,length(fract(star)-.5));
          sky += .30*point*step(.997,seed)*smoothstep(.08,.4,h)*(1.-cover);
        }
        if(boreal&&night>.9&&h>.026&&overcast<.72){
          sky+=curtains(d)*(1.-cover)*(1.-overcast)*(1.-overcast);
        }
        vec3 sunColor = mix(10.*solar,vec3(1.3,1.7,2.6),night);
        if (night>.9) {
          vec3 east=normalize(cross(sunVector,vec3(0.,1.,0.)));
          vec2 disk=vec2(dot(d,east),dot(d,cross(east,sunVector)))*75.;
          float r2=dot(disk,disk);
          float depth=sqrt(max(0.,1.-r2));
          float lambert=smoothstep(-.05,.14,dot(vec3(disk,depth),vec3(.65,.19,.736)));
          if(angle>.9994){
            float lunar=uMoon?textureLod(uLunar,.5+.496*disk,0.).r:.51+.175*billow(disk*5.);
            float maria=clamp((lunar-.186)*2.1,.18,1.24);
            sunColor=vec3(.85,1.,1.18)*maria*(.036+1.23*lambert)*(.59+.41*depth);
          }
          sky+=vec3(.054,.098,.192)*pow(angle,232.)*(1.-.88*cover);
        }
        float disc=smoothstep(.999894,.999932,angle);
        sky+=sunColor*disc*(1.-.96*cover);
        sky += solar*(1.-night)*(.14+.63*dusk)*pow(angle,170.)*(1.-cover);
        if(dusk>.5) {
          float crown=pow(angle,1050.)+.26*pow(angle,49.);
          sky+=solar*vec3(1.,.85,.53)*crown*(1.-cover);
        }
        sky = mix(sky,horizon,overcast*.67);
        gl_FragColor=vec4(mix(horizon,sky,smoothstep(.0,.054,h)),1.);
      }`,
  }))

  private stars?:ReturnType<typeof stellarField>

  constructor() {
    this.mesh.name='Atmospheric dome'
    this.mesh.layers.enable(1)
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=8
  }

  place(lat:number,id:string){
    this.transport.clear()
    const u=this.uniforms
    u.boreal.value=id==='atlantic'||id==='vevang'||id==='karvag'
    u.uDark.value=u.boreal.value?.995:id==='monument'?1:id==='furka'||id==='belvedere'||id==='gletsch'?.978:id==='bixby'||id==='rocky-creek'||id==='iroha'?.885:
      id==='fuji'?.73:id==='gate'||id==='custom'?.43:.026
    this.latitude=lat
    this.compose(100,0)
  }
  compose(clouds:number,hours:number){
    this.uniforms.cloudStrength.value=clouds*.01
    toHorizon(this.latitude,21.35+hours,this.uniforms.uHorizon.value)
  }

  pixelScale(height:number){
    this.uniforms.uPixelScale.value=Math.max(.76,Math.min(2.78,height/820))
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
    this.vapour.update(high&&this.uniforms.overcast.value<1,dt||1/60)
    this.uniforms.clock.value+=Math.max(0,Math.min(.1,dt))
    this.uniforms.detailed.value=high
    const active=high&&!!this.uniforms.night.value&&this.uniforms.overcast.value<1
    this.galaxy.enable(active)
    this.lunar.enable(active)
    if(active&&!this.stars){
      this.stars=stellarField(this.uniforms)
      this.mesh.add(this.stars)
    }
    if(this.stars)this.stars.visible=active && this.uniforms.overcast.value<.7
  }

  prepare(renderer:import('three').WebGLRenderer,p:Vector3,print=false){
    const u=this.uniforms,v=this.vapour.uniforms
    this.vapour.observer(p)
    if(v.vapour.value){
      this.transport.render(renderer,v.vapour.value,u.airField.value,u.skyEye.value,u.sunVector.value,
        u.overcast.value**2,u.clock.value,print)
    }else this.transport.clear()
    u.massMix.value=u.cloudA.value?v.massMix.value:0
    this.transport.shadow.set(v.vapour.value,p,u.skyEye.value,u.clock.value,u.sunVector.value,
      u.overcast.value**2,u.massMix.value*(1-u.night.value)*(1-u.overcast.value)*u.cloudStrength.value)
  }

  dispose() {
    this.transport.dispose()
    this.vapour.dispose()
    this.galaxy.dispose()
    this.lunar.dispose()
    if(this.stars){
      this.stars.removeFromParent()
      this.stars.geometry.dispose()
      this.stars.material.dispose()
      this.stars=undefined
    }
    this.uniforms.airField.value.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

/** Paved plazas and side streets between the metric road strips. */
export function groundFinish(light: GroundLight) {
  const valley={value:false},land=finish(valleyLand,'Yamanote · aerial colour',2)
  const survey=new Vector3()
  const material = new MeshLambertMaterial()
  const offset = new Vector2(), basin = new Vector4(), regional=new Vector3()
  material.onBeforeCompile = shader => {
    shader.uniforms.uStationGrade=valley
    shader.uniforms.uForest=land.map
    shader.uniforms.uForestReady=land.ready
    shader.uniforms.uForestArea={value:survey}
    shader.uniforms.uFloorOffset = {value:offset}
    shader.uniforms.uBasin = {value:basin}
    shader.uniforms.uBaseMap={value:regional}
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPaving; uniform vec2 uFloorOffset;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaving = (modelMatrix*vec4(position,1.)).xz+uFloorOffset;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPaving;
        uniform bool uStationGrade,uForestReady;
        uniform sampler2D uForest;
        uniform vec3 uForestArea;
        uniform vec2 uFloorOffset;
        uniform vec4 uBasin;
        uniform vec3 uBaseMap;
        ${noise}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Beyond the active basins a coarse, georeferenced apron can
        // supply both land and open water under the distant buildings.
        vec2 rel=vPaving-uFloorOffset-uBaseMap.xy;
        if(uBaseMap.z>0. && dot(rel,rel)<uBaseMap.z && distance(vPaving-uFloorOffset,cameraPosition.xz)>396.)discard;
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
        diffuseColor.rgb *= mix(1.,paver,detail) * variation;
        if(uForestReady) {
          vec2 world=vPaving-uFloorOffset;
          vec2 q=(world-uForestArea.xy)*uForestArea.z;
          float farField=smoothstep(201.,487.,length(world-cameraPosition.xz));
          float opacity=farField*(1.-smoothstep(.43,.499,max(abs(q.x),abs(q.y))));
          vec3 patchColor=texture2D(uForest,q*vec2(1.,-1.)+.5).rgb;
          diffuseColor.rgb*=mix(vec3(1.),clamp(1.95*patchColor*patchColor+.037,.081,1.24),opacity);
        }`)
    shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
      if(uStationGrade){
        ${stationHaze('length(vPaving-uFloorOffset-cameraPosition.xz)')}
      }else{
        #include <fog_fragment>
      }`)
    light.apply(shader,'1.')
  }
  return {material, offset, basin,regional,valley,land,survey}
}

import {
  DataTexture,LinearFilter,Mesh,RedFormat,ShaderMaterial,
  UniformsLib,UniformsUtils,Vector3,type Group,
} from 'three'
import type { Grade } from '../map/grade'
import { mountainHaze } from './aerial'
import { waterOptics } from './waterOptics'
import { swell,waveGrid } from './swell'
import { turbulence } from './clouds'
import { atmospheres } from './atmosphere'

/** Two-pass chamfer distance in the exposed sea floor. Two metre units
 * allow the breaking wave front to follow coves instead of latitude lines. */
export function surfField(levels:Float32Array) {
  const n=513
  const bytes=Uint8Array.from(levels,h=>h>.76?0:255)
  for(const d of [1,-1]) {
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const k=d>0?i+n*j:bytes.length-1-i-n*j
      if(bytes[k]===0)continue
      let q=bytes[k]
      if(i)q=Math.min(q,bytes[k-d]+4)
      if(j) {
        q=Math.min(q,bytes[k-d*n]+4)
        if(i)q=Math.min(q,bytes[k-d*(n+1)]+6)
        if(i<n-1)q=Math.min(q,bytes[k-d*(n-1)]+6)
      }
      bytes[k]=q
    }
  }
  const map=new DataTexture(bytes,n,n,RedFormat)
  map.magFilter=map.minFilter=LinearFilter
  map.needsUpdate=true
  return map
}

/** A single offshore surface. Low frequencies move towards land; the
 * shorter opposing waves, white caps and solar path use different speeds.
 * Reflections are analytic here, with no second ocean camera or bandwidth. */
export function pacific(parent:Group,grade:Grade){
  const survey=grade.relief!
  const foam=turbulence(),seaState=swell(),shore=surfField(survey.floor)
  const ocean={
    uClock:{value:0},uSun:{value:new Vector3()},uNight:{value:0},uRain:{value:0},uDusk:{value:0},
    uWind:{value:foam},uWaves:{value:seaState},uDist:{value:shore},uHigh:{value:true},
  }
  const material=new ShaderMaterial({
    fog:true,
    uniforms:{...UniformsUtils.clone(UniformsLib.fog),...ocean},
    vertexShader:/*glsl*/`
      varying vec2 chart;
      varying vec3 fromEye;
      attribute vec2 insolation;
      varying vec2 light;
      uniform float uClock;
      uniform sampler2D uWaves;
      uniform bool uHigh;
      #include <fog_pars_vertex>
      void main() {
        chart=position.xz;
        vec3 p=position;
        p.y=.75-smoothstep(1780.,2110.,max(abs(p.x),abs(p.z)))*smoothstep(-163.,340.,p.x)*2.;
        light=insolation;
        if(uHigh){
          // The period and phase velocity correspond to the long band
          // in the fragment shader. Break gently at the fully dry edge.
          vec3 motion=textureLod(uWaves,(chart+uClock*vec2(-7.18,1.36))/229.,.8).rgb-.5;
          float a=position.y;
          p.y+=a*motion.x*(1.253+smoothstep(-32.,70.,chart.x)*.45);
          p.xz+=motion.yz*vec2(1.52,1.14)*a;
        }
        fromEye=(modelMatrix*vec4(p,1.)).xyz-cameraPosition;
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        gl_Position.z=min(gl_Position.z,gl_Position.w*.999996);
        #include <fog_vertex>
      }`,
    fragmentShader:/*glsl*/`
      varying vec2 chart;
      varying vec3 fromEye;
      varying vec2 light;
      uniform sampler2D uWind,uDist,uWaves;
      uniform float uClock,uNight,uDusk,uRain;
      uniform vec3 uSun;
      uniform bool uHigh;
      #include <fog_pars_fragment>
      ${waterOptics}
      float wind(vec2 p) {
        return texture2D(uWind,p/128.).r;
      }
      void main(){
        vec2 p=chart;
        float distanceToLand=texture2D(uDist,(p/8.+256.5)/513.).r*510.;
        float sea=mix(max(0.,distanceToLand-4.),900.,smoothstep(1760.,2028.,max(abs(p.x),abs(p.y))));
        vec3 ray=normalize(fromEye);
        float span=waterSpan(p,length(fromEye));
        float roll=resolveSwell(span,.054);
        float mid=resolveSwell(span,.177);
        float fine=resolveSwell(span,.879);
        float t=uClock;
        float sunAccess=mix(mix(light.x,light.y,uDusk),.688,uNight);
        float swellShade=.64+.36*sunAccess;
        float drift=wind(mat2(.016,.023,-.023,.016)*p+vec2(-.04,.021)*t);
        float shallows=1.-smoothstep(2.,185.,sea+drift*22.);
        float coast=1.-smoothstep(1.,66.,sea);
        vec2 incoming=vec2(-7.18,1.36)*t;
        vec4 large=texture2D(uWaves,(p+incoming)/229.);
        mat2 chop=mat2(.82,.572,-.572,.82);
        vec4 close=texture2D(uWaves,(chop*p+vec2(-3.32,-.33)*t)/58.37);
        vec2 slope=(large.gb-.5)*.527*roll+transpose(chop)*(close.gb-.5)*.654*mid;
        vec2 along=vec2(p.x*.977-.212*p.y,.212*p.x+.977*p.y);
        float aeration=wind(along*vec2(.182,.054)-vec2(.46,.084)*t+large.r*1.97);
        float ripples=0.;
        float scatter=0.;
        float whitecaps=0.;
        if(uHigh){
          mat2 teeth=mat2(.94,-.341,.341,.94);
          vec4 ripple=texture2D(uWaves,(teeth*p+vec2(-1.46,.24)*t)/12.782);
          float warp=wind(p*.47+vec2(-.844,.333)*t+close.rg*1.78);
          vec2 curl=transpose(teeth)*(ripple.gb-.5);
          slope+=curl*(.58+.27*uRain)*fine;
          ripples=(ripple.r-.5)*fine;
          scatter=(warp-.5)*mid;
          float ridge=smoothstep(.22,.83,.53*large.a+.669*close.a+.23*ripple.a+.42*scatter);
          whitecaps=ridge*(.29+.51*warp)*smoothstep(.17,.48,aeration)*mid;
        }
        float nearFoam=sea+7.38*drift+5.3*large.r+3.4*aeration+2.83*scatter+1.2*ripples;
        // Independent sets refract along the bathymetric contour. Only
        // the strip on the leading edge of each set has solid white foam.
        float breakers=nearFoam*.317+1.116*t+.45*sin(.053*along.y+t*.382);
        float surge=.5+.5*sin(breakers);
        float sheet=.5+.5*sin(nearFoam*.696+t*1.65+1.27*large.r);
        slope.x+=.11*coast*cos(breakers)*roll;
        vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
        vec3 mirror=reflect(ray,n);
        float cosine=clamp(dot(-ray,n),0.,1.);
        float fresnel=.045+.86*pow(1.-cosine,4.);
        vec3 deep=mix(vec3(.005,.046,.103),vec3(.005,.188,.218),.79*shallows+.13*drift);
        deep=mix(deep,vec3(.056,.324,.321),.63*coast*(.565+.58*aeration));
        deep*=.887+.223*large.r+.193*(close.r-.5)+.121*ripples;
        deep*=mix(vec3(1.),vec3(.46,.365,.54),uDusk);
        deep*=swellShade*(1.-uNight*.883);
        vec3 sky=mix(fogColor*.523,vec3(.127,.275,.476)*(1.-uNight*.91),smoothstep(.0,.53,mirror.y));
        vec3 seaColor=mix(deep,sky,fresnel);
        float alignment=clamp(dot(mirror,uSun),0.,1.);
        vec3 gleam=mix(mix(vec3(1.,.925,.729),vec3(1.,.431,.161),uDusk),vec3(.48,.67,.99),uNight);
        float spec=sunGlitter(alignment,131.,span)*.582+sunGlitter(alignment,945.,span)*5.19;
        seaColor+=gleam*spec*sunAccess*(1.-.92*uRain)*(1.-.8*uNight);
        vec3 froth=mix(vec3(.79,.881,.915),fogColor,uDusk*.72)*(1.-uNight*.926)*swellShade;
        float plume=surge*.65+sheet*.287+scatter*.44+ripples*.3+.28*(aeration-.5);
        float line=smoothstep(.621,.976,plume);
        float wash=(1.-smoothstep(4.,57.,sea))*(line*(.432+.27*aeration)+.35*surge*aeration+.33*sheet*close.a);
        wash+=(1.-smoothstep(.5,17.,nearFoam))*(.81+scatter*.423);
        float foam=clamp(wash+whitecaps,.0,.944);
        seaColor=mix(seaColor,froth,foam);
        gl_FragColor=vec4(seaColor,1.);
        ${mountainHaze}
      }`,
  })
  // Start with the inexpensive surface when a phone opens in Fast.
  const mesh=new Mesh(waveGrid(survey,false),material)
  ocean.uHigh.value=false
  mesh.name='Pacific · breaking surf'
  mesh.layers.enable(1)
  mesh.frustumCulled=false
  parent.add(mesh)
  return {
    update(dt:number,night:number,rain:boolean,high:boolean){
      const preset=night===1?'night':night===0?'day':'dusk'
      ocean.uClock.value+=Math.max(0,Math.min(.1,dt))
      ocean.uSun.value.fromArray(atmospheres[preset].sunPosition).normalize()
      ocean.uNight.value=Number(preset==='night')
      ocean.uDusk.value=Number(preset==='dusk')
      ocean.uRain.value=Number(rain)
      if(ocean.uHigh.value!==high){
        mesh.geometry.dispose()
        mesh.geometry=waveGrid(survey,high)
        ocean.uHigh.value=high
      }
    },
    dispose(){
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      shore.dispose()
      seaState.dispose()
      foam.dispose()
    },
  }
}

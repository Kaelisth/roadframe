import {
  DataTexture,LinearFilter,Mesh,PlaneGeometry,RedFormat,ShaderMaterial,
  UniformsLib,UniformsUtils,Vector3,type Group,
} from 'three'
import type { Grade } from '../map/grade'
import { mountainHaze } from './aerial'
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
  const swell=turbulence(),shore=surfField(grade.relief!.floor)
  const ocean={
    uClock:{value:0},uSun:{value:new Vector3()},uNight:{value:0},uRain:{value:0},uDusk:{value:0},
    uWind:{value:swell},uDist:{value:shore},uHigh:{value:true},
  }
  const material=new ShaderMaterial({
    fog:true,
    uniforms:{...UniformsUtils.clone(UniformsLib.fog),...ocean},
    vertexShader:/*glsl*/`
      varying vec2 chart;
      varying vec3 fromEye;
      #include <fog_pars_vertex>
      void main() {
        chart=position.xz;
        vec3 p=position;
        p.y=.75-smoothstep(1780.,2110.,max(abs(p.x),abs(p.z)))*smoothstep(-163.,340.,p.x)*2.;
        fromEye=(modelMatrix*vec4(p,1.)).xyz-cameraPosition;
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        gl_Position.z=min(gl_Position.z,gl_Position.w*.999996);
        #include <fog_vertex>
      }`,
    fragmentShader:/*glsl*/`
      varying vec2 chart;
      varying vec3 fromEye;
      uniform sampler2D uWind,uDist;
      uniform float uClock,uNight,uDusk,uRain;
      uniform vec3 uSun;
      uniform bool uHigh;
      #include <fog_pars_fragment>
      float wind(vec2 p) {
        return texture2D(uWind,p/128.).r;
      }
      void main(){
        vec2 p=chart;
        float distanceToLand=texture2D(uDist,(p/8.+256.5)/513.).r*510.;
        float sea=mix(max(0.,distanceToLand-4.),900.,smoothstep(1760.,2028.,max(abs(p.x),abs(p.y))));
        vec3 ray=normalize(fromEye);
        float t=uClock;
        float drift=wind(p*.033+vec2(-.077,.017)*t);
        float surge=wind(vec2(p.x-.382*t,p.y)*vec2(.38,.122)+drift*1.28);
        float detail=wind(vec2(p.y-.19*p.x,p.x-1.21*t)*vec2(.52,.93));
        float coast=1.-smoothstep(6.,106.,sea+drift*24.);
        float shelf=(1.-smoothstep(8.,234.,sea))*smoothstep(.03,.387,drift);
        vec2 passing=vec2(p.x*.755+p.y*.144,p.x*.319+p.y*.563);
        vec2 theta=vec2(.39,.57)*passing+drift*3.62-vec2(.76,1.09)*t;
        vec2 atten=1.-smoothstep(vec2(.52),vec2(3.),fwidth(theta));
        float caps=0.;
        vec2 ripple=vec2(surge-.5,detail-.5);
        if(uHigh) {
          vec2 small=vec2(wind(p*vec2(1.08,.65)-t*.63),wind(p*vec2(-.5,1.86)+t*.37))-.5;
          ripple+=.52*small;
          float plume=sin(theta.x*2.24+drift*2.41)*.19*atten.x+surge*.63+detail*.35;
          caps=smoothstep(.9,1.117,plume);
        }
        vec3 n=normalize(vec3(ripple.x*.42+.044*cos(theta.x)*atten.x,1.,ripple.y*.35+.032*sin(theta.y)*atten.y));
        vec3 mirror=reflect(ray,n);
        float cosine=clamp(dot(-ray,n),0.,1.);
        float fresnel=.08+.78*pow(1.-cosine,3.6);
        vec3 deep=mix(vec3(.011,.085,.142),vec3(.014,.213,.231),shelf*(.74+.4*surge));
        deep=mix(deep,vec3(.084,.383,.347),coast*drift);
        deep*=.75+.37*surge+.14*detail;
        deep*=mix(vec3(1.),vec3(.39,.27,.41),uDusk);
        deep*=1.-uNight*.88;
        vec3 sky=mix(fogColor*.728,vec3(.171,.337,.506)*(1.-uNight*.9),smoothstep(.0,.45,mirror.y));
        vec3 seaColor=mix(deep,sky,fresnel);
        float alignment=clamp(dot(mirror,uSun),0.,1.);
        vec3 light=mix(mix(vec3(1.,.92,.7),vec3(1.,.366,.105),uDusk),vec3(.48,.67,.99),uNight);
        float spec=pow(alignment,141.)*.83+pow(alignment,1150.)*5.;
        seaColor+=light*spec*(1.-.92*uRain)*(1.-.8*uNight);
        float travel=sea+drift*18.+surge*8.+detail*4.;
        float wave=sin(travel*.646+t*.96);
        float foam=(1.-smoothstep(4.,42.,sea))*(smoothstep(.38,.98,wave)*(.15+.73*detail)+.13*surge);
        foam+=1.-smoothstep(0.,12.,sea+surge*8.);
        vec3 froth=mix(vec3(.838,.896,.896),fogColor,uDusk*.68)*(1.-uNight*.917);
        seaColor=mix(seaColor,froth,clamp(foam+caps*.376,0.,.888));
        gl_FragColor=vec4(seaColor,1.);
        ${mountainHaze}
      }`,
  })
  const mesh=new Mesh(new PlaneGeometry(23500,23500,112,112).rotateX(-Math.PI*.5),material)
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
      ocean.uHigh.value=high
    },
    dispose(){
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      shore.dispose()
      swell.dispose()
    },
  }
}

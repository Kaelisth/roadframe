import {
  BufferAttribute,BufferGeometry,Color,DoubleSide,Mesh,ShaderMaterial,Vector3,type Group,
} from 'three'
import data from '../data/atlas/habitat/basin.bin?url'
import { readPacked } from '../map/archive'
import { composeAtmosphere, type LightingPreset, type WeatherKind } from './atmosphere'
import type { WaterFinish } from './water'

/** Mapzen relief and OpenStreetMap tidal contours. The triangle depth
 * curve is the same as the surveyed distant buildings. Compress only
 * depth, never bearing, apparent height or angle above the horizon. */
export function bayTerrain(bytes:ArrayBuffer){
  const header=new Uint32Array(bytes,0,5)
  const [magic,n,faces,w,sea]=header
  if(magic!==0x31594142||n+w>65535||bytes.byteLength!==20+8*w+9*n+6*(faces+sea))
    throw Error('Unexpected coastal mesh')
  let start=20
  const water=new Int32Array(bytes,start,2*w)
  start+=water.byteLength
  const shelf=new Uint16Array(bytes,start,3*sea)
  start+=shelf.byteLength
  const rock=new Int16Array(bytes,start,3*n)
  start+=rock.byteLength
  const earth=new Uint16Array(bytes,start,3*faces)
  start+=earth.byteLength
  const land=new Uint8Array(bytes,start,n*3)
  const p=new Float32Array(3*(w+n)),sample=new Uint8Array(p.length),index=new Uint16Array(3*(sea+faces))
  for(let i=0;i<w;i++){
    p[3*i]=3072+water[2*i]*.25
    p[3*i+1]=.126
    p[3*i+2]=-2048+water[2*i+1]*.25
  }
  for(let i=0;i<n;i++){
    const j=3*(i+w)
    p[j]=3072+rock[3*i]
    p[j+1]=rock[3*i+2]/16
    p[j+2]=-2048+rock[3*i+1]
    sample[j]=Math.max(1,land[i*3])
    sample[j+1]=land[i*3+1]
    sample[j+2]=land[i*3+2]
  }
  index.set(shelf)
  for(let i=0;i<earth.length;i++)index[shelf.length+i]=earth[i]+w
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(p,3))
  g.setAttribute('residue',new BufferAttribute(sample,3,true))
  g.setIndex(new BufferAttribute(index,1))
  g.computeVertexNormals()
  return g
}

const vertexShader=/*glsl*/`
  attribute vec3 residue;
  varying vec3 measured,chart,viewRay,facet;
  flat varying float tide;
  void main(){
    measured=residue;
    chart=position;
    viewRay=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
    facet=normal;
    tide=step(residue.r,0.);
    vec3 v=(modelViewMatrix*vec4(position,1.)).xyz;
    float d=length(v),r=max(0.,d-560.);
    v*=min(1.,(560.+1000.*r/(r+1200.))/max(.01,d));
    gl_Position=projectionMatrix*vec4(v,1.);
  }`

const fragmentShader=/*glsl*/`
  varying vec3 measured,chart,viewRay,facet;
  flat varying float tide;
  uniform vec3 mist,sun;
  uniform float dark,dusk,storm,phase;
  uniform mat4 projector;
  uniform sampler2D skyline;
  uniform float enabled;
  float seed(vec2 k){
    vec3 a=fract(k.xyx*vec3(.1727,.1161,.1419));
    a+=dot(a,a.yzx+21.71);
    return fract((a.x+a.y)*a.z);
  }
  float ripple(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(seed(i),seed(i+vec2(1.,0.)),f.x),mix(seed(i+vec2(0.,1.)),seed(i+vec2(1.)),f.x),f.y)-.5;
  }
  vec3 inlet(float dist){
    vec2 uv=chart.xz;
    vec2 q=vec2(uv.x-.68*uv.y,uv.y+.68*uv.x);
    float swell=ripple(q*vec2(.049,.131)+phase*vec2(.12,-.22));
    float roll=ripple(q*vec2(.22,.56)+phase*vec2(-.21,.32)+swell);
    float cap=ripple(q*vec2(.859,1.67)+phase*vec2(.37,.64)+roll*1.63);
    float wind=roll*.51+swell+.27*cap;
    vec3 n=normalize(vec3((swell-roll)*.113,1.,.131*wind));
    vec3 r=reflect(-normalize(viewRay),n);
    float grazing=pow(1.-clamp(dot(normalize(viewRay),n),0.,1.),4.);
    vec3 base=mix(mix(vec3(.018,.114,.142),vec3(.071,.066,.081),dusk),vec3(.005,.016,.038),dark);
    vec3 sky=mix(mix(vec3(.316,.517,.802),vec3(.593,.298,.18),dusk),vec3(.047,.071,.139),dark);
    vec3 reflection=mix(sky,mist,.44*grazing);
    if(enabled>.5){
      vec4 p=projector*vec4(cameraPosition-viewRay,1.);
      vec2 v=p.xy/max(.01,p.w)*.5+.5;
      v+=vec2(.011*roll,.055*wind)*mix(1.,.19,smoothstep(40.,1240.,dist));
      float edge=max(abs(v.x-.5),abs(v.y-.5));
      vec3 mirrored=texture2D(skyline,v).rgb;
      reflection=mix(reflection,min(mirrored,vec3(3.)),.89*(1.-smoothstep(.414,.498,edge)));
    }
    float glow=pow(max(.0,dot(r,sun)),91.);
    vec3 fleck=mix(vec3(3.51,3.09,2.14),vec3(5.73,2.14,.58),dusk)*glow*(1.-.89*dark);
    return (mix(base,reflection,.206+.72*grazing)+fleck)*(.92+.3*wind+.077*cap);
  }
  void main(){
    vec3 color;
    float d=length(viewRay);
    float fade=0.;
    if(tide>.5){
      color=inlet(d);
      fade=exp(-d*(.00018+storm*.00091));
    }else{
      if(d<394.)discard;
      vec2 p=chart.xz;
      float key=max(0.,dot(normalize(facet),sun));
      float hill=.071*ripple(p*.012)+.18*ripple(p*.0031);
      float roof=smoothstep(.043,.33,measured.b+hill);
      float forest=smoothstep(.071,.62,measured.g+hill);
      vec3 scrub=mix(vec3(.262,.211,.104),vec3(.042,.093,.049),forest);
      vec3 stone=mix(vec3(.158,.155,.17),vec3(.41,.377,.323),measured.r);
      color=mix(scrub,stone,roof)*(.72+measured.r*.69);
      color*=mix(vec3(.35,.548,.76),vec3(.37,.326,.388),dusk)+key*mix(vec3(.832),vec3(1.41,.719,.38),dusk);
      color=mix(color,color*vec3(.072,.146,.283),dark);
      if(dark+dusk>.01){
        vec2 p2=mat2(.926,.377,-.377,.926)*p/vec2(73.,41.);
        float flash=seed(floor(p2));
        float lamp=smoothstep(.57,.93,flash)*roof;
        vec2 reach=abs(fract(p2)-.5)*vec2(1.7,1.);
        float line=1.-smoothstep(.068,.324,min(reach.x,reach.y));
        vec3 tint=mix(vec3(.82,.42,.117),vec3(.37,.579,.847),flash*flash);
        color+=tint*lamp*(dark+.217*dusk)*(.37+line*.54);
      }
      // Distant ridges retain colour separation in dry marine air.
      fade=exp(-d*(.000109+storm*.00071))*(.826+.114*smoothstep(31.,315.,chart.y));
    }
    gl_FragColor=vec4(mix(mist,color,fade),1.);
  }`

export class BayBasin {
  private readonly controller=new AbortController()
  private mesh?:Mesh<BufferGeometry,ShaderMaterial>
  private light=''
  get loaded(){return this.mesh?.visible===true}
  constructor(root:Group,water:WaterFinish){
    const signal=this.controller.signal
    void readPacked(data,signal).then(bytes=>{
      if(signal.aborted)return
      const g=bayTerrain(bytes)
      const mat=new ShaderMaterial({
        vertexShader,fragmentShader,side:DoubleSide,
        uniforms:{...water.optics,mist:{value:new Color()},sun:{value:new Vector3()},
          storm:{value:0},dark:{value:0},dusk:{value:0}},
      })
      this.mesh=new Mesh(g,mat)
      this.mesh.name='Bay waters and coastal ranges'
      this.mesh.frustumCulled=false
      this.mesh.visible=false
      root.add(this.mesh)
    }).catch(()=>{/* A failed optional sight leaves the resident shore intact. */})
  }
  update(preset:LightingPreset,weather:WeatherKind,range:number){
    if(!this.mesh)return
    this.mesh.visible=weather!=='fog'&&range<9500
    if(!this.mesh.visible||this.light===preset+weather)return
    this.light=preset+weather
    const p=composeAtmosphere(preset,weather)
    const u=this.mesh.material.uniforms
    u.sun.value.fromArray(p.sunPosition).normalize()
    u.mist.value.setHex(p.background)
    u.dark.value=Number(preset==='night')
    u.dusk.value=Number(preset==='dusk')
    u.storm.value=weather==='rain'?1:0
  }
  dispose(){
    this.controller.abort()
    this.mesh?.removeFromParent()
    this.mesh?.geometry.dispose()
    this.mesh?.material.dispose()
    this.mesh=undefined
  }
}

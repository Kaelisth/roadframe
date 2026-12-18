import {
  BufferAttribute,BufferGeometry,Color,DoubleSide,Mesh,ShaderMaterial,Vector3,type Group,
} from 'three'
import { finish } from './finish'
import { pageMesh } from './pages'
import data from '../data/atlas/habitat/basin.bin?url'
import { readPacked } from '../map/archive'
import { composeAtmosphere, type LightingPreset, type WeatherKind } from './atmosphere'
import { reflectedShore, waterOptics, windTrains } from './waterOptics'
import type { WaterFinish } from './water'

/** Mapzen relief and OpenStreetMap tidal contours. The triangle depth
 * curve is the same as the surveyed distant buildings. Compress only
 * depth, never bearing, apparent height or angle above the horizon. */
export function bayTerrain(bytes:ArrayBuffer){
  const header=new Uint32Array(bytes,0,5)
  const [magic,n,faces,w,sea]=header
  const harbour=magic===0x314f5954
  const riviera=magic===0x314f434d||harbour
  const ox=riviera?0:3072,oz=riviera?0:-2048
  if((!riviera&&magic!==0x31594142)||n+w>65535||bytes.byteLength!==20+8*w+(riviera?13:9)*n+6*(faces+sea))
    throw Error('Unexpected coastal mesh')
  let start=20
  const water=new Int32Array(bytes,start,2*w)
  start+=water.byteLength
  const cliffs=new Int32Array(bytes,start,riviera?n*2:0)
  start+=cliffs.byteLength
  const shelf=new Uint16Array(bytes,start,3*sea)
  start+=shelf.byteLength
  const rock=new Int16Array(bytes,start,riviera?n:3*n)
  start+=rock.byteLength
  const earth=new Uint16Array(bytes,start,3*faces)
  start+=earth.byteLength
  const land=new Uint8Array(bytes,start,n*3)
  const p=new Float32Array(3*(w+n)),sample=new Uint8Array(p.length),index=new Uint16Array(3*(sea+faces))
  for(let i=0;i<w;i++){
    p[3*i]=ox+water[2*i]*.25
    p[3*i+1]=harbour?-4.37:.126
    p[3*i+2]=oz+water[2*i+1]*.25
  }
  for(let i=0;i<n;i++){
    const j=3*(i+w)
    p[j]=riviera?cliffs[2*i]*.125:ox+rock[3*i]
    p[j+1]=rock[riviera?i:3*i+2]/(harbour?8:16)
    p[j+2]=riviera?cliffs[2*i+1]*.125:oz+rock[3*i+1]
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
    // Preserve w: the projected chart must remain perspective-correct
    // across kilometre-long triangles as the eye moves along the coast.
    float scale=min(1.,(560.+1000.*r/(r+1200.))/max(.01,d));
    gl_Position=projectionMatrix*vec4(v,1.);
    gl_Position.z+=projectionMatrix[3][2]*(1./max(.00001,scale)-1.);
  }`

const fragmentShader=/*glsl*/`
  varying vec3 measured,chart,viewRay,facet;
  flat varying float tide;
  uniform vec3 mist,sun;
  uniform float dark,dusk,storm,phase;
  uniform mat4 projector;
  uniform sampler2D skyline;
  uniform float enabled;
  #ifdef RIVIERA
    uniform sampler2D coastField;
    uniform bool coastReady;
    vec4 surfaceMask(vec2 p){
      #ifdef TOKYO_BAY
        vec2 uv=vec2(p.x+2352.,1902.-p.y)/6144.;
      #else
        vec2 uv=vec2(p.x+336.,464.-p.y)/1344.;
      #endif
      float inside=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
      return coastReady?vec4(texture2D(coastField,clamp(uv,.002,.998)).rgb,
        smoothstep(.003,.042,inside)):vec4(.0);
    }
  #endif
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
  ${waterOptics}
  ${windTrains}
  ${reflectedShore}
  vec3 inlet(float dist){
    vec2 uv=chart.xz;
    vec2 q=vec2(uv.x-.68*uv.y,uv.y+.68*uv.x);
    float span=waterSpan(uv,dist);
    float fetchWave=ripple(q*vec2(.009,.018)+phase*vec2(.043,-.092))*resolveSwell(span,.022);
    float swell=ripple(q*vec2(.049,.131)+phase*vec2(.12,-.22))*resolveSwell(span,.147)+fetchWave*.33;
    float roll=ripple(q*vec2(.22,.56)+phase*vec2(-.21,.32)+swell)*resolveSwell(span,.629);
    float cap=ripple(q*vec2(.859,1.67)+phase*vec2(.37,.64)+roll*1.63)*resolveSwell(span,1.98);
    float wind=roll*.51+swell+.27*cap;
    vec2 detailWave=windSlope(uv,phase,span)*.81;
    vec3 n=normalize(vec3((swell-roll)*.113+detailWave.x,1.,.131*wind+detailWave.y));
    vec3 r=reflect(-normalize(viewRay),n);
    float grazing=pow(1.-clamp(dot(normalize(viewRay),n),0.,1.),4.);
    vec3 base=mix(mix(vec3(.018,.114,.142),vec3(.071,.066,.081),dusk),vec3(.005,.016,.038),dark);
    #ifdef RIVIERA
      #ifdef TOKYO_BAY
        base=mix(base,vec3(.011,.104,.134)+vec3(.031,.091,.087)*swell,.76*(1.-dark)*(1.-dusk));
      #else
      base=mix(base,mix(vec3(.004,.105,.175),vec3(.013,.249,.229),.54+.33*swell),.78*(1.-dark)*(1.-dusk));
      #endif
    #endif
    vec3 sky=mix(mix(vec3(.316,.517,.802),vec3(.593,.298,.18),dusk),vec3(.047,.071,.139),dark);
    vec3 reflection=mix(sky,mist,.44*grazing);
    if(enabled>.0){
      vec4 p=projector*vec4(cameraPosition-viewRay,1.);
      vec2 perturb=(vec2(.011*roll,.055*wind)+detailWave*vec2(.07,.24))*mix(1.,.19,smoothstep(40.,1240.,dist));
      reflection=shoreImage(skyline,p,reflection,perturb,span,.89*enabled);
    }
    float glow=sunGlitter(dot(r,sun),91.,span);
    vec3 fleck=mix(vec3(3.51,3.09,2.14),vec3(5.73,2.14,.58),dusk)*glow*(1.-.89*dark);
    vec3 sea=(mix(base,reflection,.206+.72*grazing)+fleck)*(.92+.3*wind+.077*cap);
    #ifdef RIVIERA
      vec4 field=surfaceMask(uv+vec2(roll,cap)*.389);
      float reach=smoothstep(.094,.691,field.g);
      float clearDay=(1.-dark)*(1.-dusk);
      // Saturation increases on the shallow shelf outside the concrete
      // quays. The colour of a hull survives the contact penumbra.
      vec3 shoal=vec3(.008,.101,.071)*clearDay*reach*(1.-reach)*1.77;
      float murk=mix(.178+.097*wind,1.,reach);
      float foam=smoothstep(.228,.52,cap+.41*roll)*(.11+.048*wind)*reach*(1.-reach);
      sea=mix(sea,sea*murk+shoal+vec3(1.03,1.21,1.34)*foam*(1.-dark*.69),field.a);
    #endif
    return sea;
  }
  void main(){
    vec3 color;
    float d=length(viewRay);
    float fade=0.;
    if(tide>.5){
      color=inlet(d);
      fade=exp(-d*(.00018+storm*.00091));
    }else{
      #ifndef RIVIERA
        if(d<394.)discard;
      #endif
      vec2 p=chart.xz;
      float key=max(0.,dot(normalize(facet),sun));
      float hill=.071*ripple(p*.012)+.18*ripple(p*.0031);
      float roof=smoothstep(.043,.33,measured.b+hill);
      float forest=smoothstep(.071,.62,measured.g+hill);
      vec3 scrub=mix(vec3(.262,.211,.104),vec3(.042,.093,.049),forest);
      vec3 stone=mix(vec3(.158,.155,.17),vec3(.41,.377,.323),measured.r);
      color=mix(scrub,stone,roof)*(.72+measured.r*.69);
      #ifdef RIVIERA
        float face=smoothstep(.13,.62,1.-normalize(facet).y);
        float grit=ripple(p*.49)+ripple(p*1.87)*.47;
        vec3 cliff=mix(vec3(.179,.142,.113),vec3(.498,.456,.378),.55+hill*2.+grit*.28);
        vec3 pine=mix(vec3(.151,.165,.058),vec3(.036,.097,.059),forest);
        vec3 tile=mix(vec3(.126,.124,.12),vec3(.513,.432,.349),measured.r);
        color=mix(mix(pine,tile,roof),cliff,face*(1.-.56*roof))*(.65+measured.r*.73+grit*.125);
        vec4 field=surfaceMask(p);
        // The three measured fields have independent material responses:
        // botanical cover, indirect visibility and public paving.
        float garden=smoothstep(.123,.758,field.r+.119*grit);
        float walk=smoothstep(.17,.36,field.b);
        float lanes=smoothstep(.44,.743,field.b);
        float occlusion=.35+.64*smoothstep(.123,.775,field.g);
        vec3 grass=mix(vec3(.153,.192,.055),vec3(.047,.103,.032),garden);
        grass*=.923+grit*.32+ripple(p*.097)*.42;
        vec3 walkways=mix(vec3(.293,.247,.197),vec3(.517,.46,.362),walk);
        vec3 natural=mix(walkways,grass,garden);
        vec3 tar=mix(natural,vec3(.094,.093,.104),lanes);
        float grain=seed(floor(p*8.25))-.5;
        float rockFace=smoothstep(.12,.72,face)*(1.-max(garden,walk));
        float rough=1.+grit*.16+.055*grain;
        vec3 land=mix(tar,cliff,rockFace)*occlusion*rough;
        #ifdef TOKYO_BAY
          land=mix(land,vec3(.147,.148,.146)*(.84+.33*grit),face);
          land*=.888+.06*grit;
        #endif
        color=mix(color,land,field.a*.986);
        roof=max(roof,lanes*.6*field.a);
      #endif
      color*=mix(vec3(.35,.548,.76),vec3(.37,.326,.388),dusk)+key*mix(vec3(.832),vec3(1.41,.719,.38),dusk);
      color=mix(color,color*vec3(.072,.146,.283),dark);
      if(dark+dusk>.01){
        vec2 p2=mat2(.926,.377,-.377,.926)*p/vec2(73.,41.);
        float flash=seed(floor(p2));
        float lamp=smoothstep(.57,.93,flash)*roof;
        #ifdef RIVIERA
          lamp*=smoothstep(400.,1500.,length(p));
        #endif
        vec2 reach=abs(fract(p2)-.5)*vec2(1.7,1.);
        float line=1.-smoothstep(.068,.324,min(reach.x,reach.y));
        vec3 tint=mix(vec3(.82,.42,.117),vec3(.37,.579,.847),flash*flash);
        color+=tint*lamp*(dark+.217*dusk)*(.37+line*.54);
      }
      // Distant ridges retain colour separation in dry marine air.
      fade=exp(-d*(.000109+storm*.00071))*(.826+.114*smoothstep(31.,315.,chart.y));
    }
    #ifdef RIVIERA
      fade*=exp(-d*(.000085+storm*storm*.00018));
      fade=mix(fade,1.,.81*exp(-d*(.006+storm*.01)));
    #endif
    #ifdef TOKYO_BAY
      if(chart.y>68.&&d>7200.){
        float summit=smoothstep(2014.,2700.,chart.y+167.*ripple(chart.xz*.003));
        vec3 ridge=mix(vec3(.091,.164,.22),vec3(.961,.957,.942),summit);
        color=ridge*mix(vec3(1.),vec3(.452,.257,.291),dusk)*(1.-.895*dark);
        fade=(.229+.173*summit)*(1.-smoothstep(.0,.7,storm));
      }
    #endif
    gl_FragColor=vec4(mix(mist,color,fade),1.);
  }`

export class BayBasin {
  private readonly controller=new AbortController()
  private mesh?:Mesh<BufferGeometry,ShaderMaterial>
  private light=''
  get loaded(){return this.mesh?.visible===true}
  private field?:ReturnType<typeof finish>
  private riviera:boolean
  constructor(root:Group,water:WaterFinish,coast?:{mesh:BufferGeometry;field:string;tokyo?:boolean}){
    const riviera=this.riviera=!!coast
    const install=(g:BufferGeometry)=>{
      const mat=new ShaderMaterial({
        defines:coast?.tokyo?{RIVIERA:1,TOKYO_BAY:1}:riviera?{RIVIERA:1}:{},
        vertexShader,fragmentShader,side:DoubleSide,
        uniforms:{...water.optics,coastField:this.field?.map??{value:null},
          coastReady:this.field?.ready??{value:false},mist:{value:new Color()},sun:{value:new Vector3()},
          storm:{value:0},dark:{value:0},dusk:{value:0}},
      })
      this.mesh=new Mesh(g,mat)
      this.mesh.name=coast?.tokyo?'Tokyo Bay · Kantō Plain':riviera?'Port Hercule and the Maritime Alps':'Bay waters and coastal ranges'
      this.mesh.frustumCulled=false
      this.mesh.visible=false
      if(riviera)pageMesh(this.mesh,122,Infinity,Infinity,true)
      root.add(this.mesh)
    }
    if(coast){
      this.field=finish(coast.field,coast.tokyo?'Tokyo Bay · material survey':'Port Hercule · material survey',2)
      this.field.enable(true)
      install(coast.mesh)
    }else{
      const signal=this.controller.signal
      void readPacked(data,signal).then(bytes=>{
        if(!signal.aborted)install(bayTerrain(bytes))
      }).catch(()=>{/* A failed optional sight leaves the resident shore intact. */})
    }
  }
  update(preset:LightingPreset,weather:WeatherKind,range:number){
    if(!this.mesh)return
    this.mesh.visible=(!!this.riviera||weather!=='fog')&&range<9500
    if(!this.mesh.visible||this.light===preset+weather)return
    this.light=preset+weather
    const p=composeAtmosphere(preset,weather)
    const u=this.mesh.material.uniforms
    u.sun.value.fromArray(p.sunPosition).normalize()
    u.mist.value.setHex(p.background)
    u.dark.value=Number(preset==='night')
    u.dusk.value=Number(preset==='dusk')
    u.storm.value=weather==='fog'?6:weather==='rain'?1:0
  }
  dispose(){
    this.controller.abort()
    this.field?.dispose()
    this.mesh?.removeFromParent()
    this.mesh?.geometry.dispose()
    this.mesh?.material.dispose()
    this.mesh=undefined
  }
}

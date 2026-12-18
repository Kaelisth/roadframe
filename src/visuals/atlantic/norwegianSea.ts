import {
  BufferAttribute,BufferGeometry,DataTexture,LinearFilter,Mesh,RGFormat,ShaderMaterial,UniformsLib,UniformsUtils,Vector2,type Group,
} from 'three'
import { reflectedShore, waterOptics, windTrains } from '../waterOptics'
import type { WaterFinish } from '../water'
import { shelfHeight,shelfWidth } from './survey'
import { coastFragment,coastVertex,northernDepth,rockyWeather,shadowLookup,type Lighting } from './skerries'

/** Concentric density follows the vehicle and keeps the distant horizon
 * in a single draw. The wave train is evaluated in fixed survey space. */
function oceanGrid(radius:number){
  const n=2*radius+1,p=new Float32Array(n*n*3),tri=new Uint16Array(6*(n-1)*(n-1))
  const cut=(k:number)=>{
    const t=k/radius-1
    return 148*t+359*t**5+2540*t**11+29800*t**29
  }
  // A vertex on the outer ring may represent several kilometres of
  // water. Aliased vertex displacement cannot be repaired by fragment AA.
  const widths=Array.from({length:n},(_,k)=>cut(Math.min(n-1,k+1))-cut(Math.max(0,k-1)))
  const pitch=new Float32Array(n*n)
  let used=0
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const a=i*n+j
    pitch[a]=.5*Math.max(widths[i],widths[j])
    p[a*3]=cut(j)
    p[a*3+2]=cut(i)
    if(!i||!j)continue
    tri[used++]=a-n-1;tri[used++]=a-1;tri[used++]=a
    tri[used++]=a;tri[used++]=a-n;tri[used++]=a-n-1
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(p,3))
  g.setAttribute('samplePitch',new BufferAttribute(pitch,1))
  g.setIndex(new BufferAttribute(tri,1))
  return g
}

const seaAtlas=/*glsl*/`
  uniform sampler2D surf;
  varying vec3 axis,viewRay;
  varying float displacement;
  uniform float phase;
  vec3 soundings(vec2 p){
    vec2 uv=(p+vec2(4096.,1536.))/vec2(8192.,4096.);
    vec2 reach=min(uv,1.-uv);
    float valid=smoothstep(.002,.041,min(reach.x,reach.y));
    vec2 h=texture2D(surf,uv).rg;
    return vec3(mix(111.,(h.r*255.-32.)*.5,valid),h.g*valid,valid);
  }
  vec4 wave(vec2 p,float t){
    // Four deep-water trains. Angular frequency follows sqrt(g*k).
    return vec4(dot(p,vec2(.156,.224)),dot(p,vec2(.022,.438)),
      dot(p,vec2(.617,.341)),dot(p,vec2(-.293,.792)))-t*vec4(1.634,2.074,2.632,2.876);
  }
`

const vertexShader=/*glsl*/`
  ${coastVertex}
  attribute float samplePitch;
  uniform vec2 focus;
  uniform float storm;
  ${northernDepth}
  ${seaAtlas}
  void main(){
    vec2 p=position.xz+focus;
    vec4 train=wave(p,phase);
    float rough=smoothstep(0.,1.,storm)*(1.-smoothstep(1.,4.,storm));
    float amp=.93+1.25*rough;
    float near=1.-smoothstep(172.,747.,length(position.xz));
    float d=soundings(p).x;
    amp*=near*(.59+.41*smoothstep(.0,13.,d));
    vec4 band=1.-smoothstep(vec4(.18),vec4(.69),samplePitch*vec4(.0435,.0698,.1122,.1344));
    displacement=dot(sin(train)*band,vec4(.297,.137,.077,.044))*amp;
    p-=cos(train.x)*vec2(.174,.25)*amp*band.x;
    p-=cos(train.y)*vec2(.007,.117)*amp*band.y;
    axis=vec3(p.x,displacement,p.y);
    vec3 world=(modelMatrix*vec4(axis,1.)).xyz;
    vec2 delta=world.xz-cameraPosition.xz;
    world.y-=dot(delta,delta)/12742000.;
    ${shadowLookup('vec3(0.,1.,0.)')}
    viewRay=cameraPosition-world;
    gl_Position=horizonDepth(-mat3(viewMatrix)*viewRay);
  }
`
const fragmentShader=/*glsl*/`
  ${coastFragment}
  uniform mat4 projector;
  uniform vec4 vessel;
  ${waterOptics}
  ${windTrains}
  ${reflectedShore}
  uniform sampler2D skyline;
  uniform float enabled;
  ${seaAtlas}
  ${rockyWeather}
  void main(){
    vec2 p=axis.xz;
    vec3 eye=normalize(viewRay);
    float d=length(viewRay);
    float span=waterSpan(p,d);
    vec3 shore=soundings(p);
    float airSea=smoothstep(.0,1.,storm)*(1.-smoothstep(1.,4.,storm));
    float t=phase;
    float near=1.-smoothstep(215.,934.,d);
    float gust=mix(.5,grain(p*.026-vec2(.093,.17)*t),resolveSwell(span,.026));
    vec4 band=1.-smoothstep(vec4(.15),vec4(.74),span*vec4(.0435,.0698,.1122,.1344));
    vec2 env=windSlope(p,t,span);
    vec4 c=cos(wave(p+env*2.81,t))*band;
    vec2 acc=vec2(dot(c,vec4(.0463,.003,.0475,-.0129)),dot(c,vec4(.0665,.06,.0263,.0348)));
    vec2 wind=vec2(.53,.834);
    vec2 q=mat2(.834,.53,-.53,.834)*p;
    float fold=(grain(q*vec2(.304,.493)-t*vec2(.06,.79)+acc*1.31)-.5)*resolveSwell(span,.49);
    float chop=(grain(q*vec2(.875,1.979)+vec2(.245,-1.64)*t+fold*1.54)-.5)*resolveSwell(span,1.97);
    float capillary=.0;
    if(high&&near>.01&&span<.12){
      capillary=(grain(q*vec2(2.8,7.48)+chop+vec2(.67,-2.64)*t)-.5)*resolveSwell(span,7.48);
      capillary+=.33*(grain(p*19.4-t*.99)-.5)*resolveSwell(span,19.4);
    }
    float rollOff=1.-smoothstep(.041,1.36,span);
    float shadow=getShadowMask();
    float windward=(.71+.54*gust)*(.36+.64*rollOff);
    vec2 ripples=vec2(.082*fold-.126*chop+capillary*.062,.099*fold+.069*chop-.10*capillary);
    vec2 normalXZ=(acc*(.48+.44*near)+env*(.95+.43*gust)-ripples*windward*(.61+.39*near))*(1.+.72*airSea);
    vec3 n=normalize(vec3(-normalXZ.x,1.,-normalXZ.y));
    vec3 reflected=reflect(-eye,n);
    float fresnel=.023+.956*pow(1.-clamp(dot(n,eye),0.,1.),4.5);
    float daylight=1.-night;
    vec3 deep=mix(vec3(.007,.064,.104),vec3(.008,.044,.073),dusk);
    vec3 shallow=mix(vec3(.021,.269,.245),vec3(.047,.104,.119),dusk);
    float reef=.87*shore.y+.47*(1.-smoothstep(3.,76.,shore.x));
    vec3 colour=mix(deep,shallow,clamp(reef*.881,.0,1.));
    colour*=(.65+.51*gust+.26*fold+.218*displacement)*(.53+.47*shadow);
    colour=mix(colour,colour*vec3(.079,.22,.306),night);
    float highSky=smoothstep(.0,.56,reflected.y);
    vec3 zenith=mix(vec3(.08,.294,.585),vec3(.207,.113,.194),dusk);
    zenith=mix(zenith,vec3(.012,.025,.082),night);
    vec3 sky=mix(mist,zenith,highSky);
    float edgeLight=pow(max(.0,dot(reflected,sun)),9.);
    vec3 solar=mix(vec3(1.,.913,.752),vec3(1.,.396,.106),dusk);
    solar=mix(solar,vec3(.106,.251,.426),night);
    sky+=solar*edgeLight*(.11+.62*dusk)*(1.-night*.21);
    if(enabled>.0) {
      vec4 clip=projector*vec4(cameraPosition-viewRay,1.);
      vec2 perturb=normalXZ*vec2(.115,.39)*(.53+near*.82);
      sky=shoreImage(skyline,clip,sky,perturb,span,.91*enabled);
    }
    colour=mix(colour,sky,(.16+fresnel*.74)*(.94+.06*gust));
    vec3 halfV=normalize(sun+eye);
    float alpha=clamp(dot(n,halfV),.0,1.);
    float glint=4.27*sunGlitter(alpha,1210.,span)+.44*sunGlitter(alpha,144.,span);
    glint*=(.42+.58*gust)*shadow*(.087+.913*rollOff);
    colour+=solar*glint*(1.-smoothstep(.0,.97,storm))*(.63+.44*fresnel);
    // A thin swash line remains in contact with the land. The thicker
    // curling band runs shoreward, breaks, and dissipates into bubbles.
    float seabed=max(.0,shore.x);
    float wash=t*.219+seabed*.107+fold*.37+gust*.53+displacement*.17;
    float pulse=abs(fract(wash)-.5);
    float breaking=(1.-smoothstep(.061,.211,pulse))*(1.-smoothstep(4.,19.+7.*airSea,seabed));
    float front=seabed-.643*fold-.527*chop-.61*displacement;
    float swash=1.-smoothstep(-.443,1.664+airSea*1.36+gust*1.084,front);
    float cap=smoothstep(.29,.63,displacement+.258*fold+.119*chop);
    float bubbles=mix(.5,grain(p*1.357+chop*1.27-wind*t*.64+capillary),resolveSwell(span,1.357));
    float foam=max((.529+.276*gust)*swash,breaking*(.392+.31*airSea));
    foam=max(foam,cap*(.32+.51*airSea));
    foam=smoothstep(.081,.959,foam*(.468+1.068*bubbles+.92*chop+.239*capillary+.23*fold));
    foam*=.831-.57*smoothstep(193.,764.,d);
    vec3 froth=mix(vec3(.799,.89,.921),vec3(.826,.598,.466),dusk);
    froth=mix(froth,vec3(.076,.135,.193),night);
    // The bow and stern wakes are foam on the same moving water
    // surface. Offset the wake axis in the direction of the turn.
    vec2 delta=p-vessel.xy;
    if(dot(delta,delta)<8600.) {
      float abaft=-dot(delta,vessel.zw);
      float sideways=dot(delta,vec2(-vessel.w,vessel.z));
      float wake=abs(sideways+.00376*max(abaft,0.)*max(abaft,0.));
      float spread=max(.0,abaft+11.6);
      float lip=smoothstep(.0,4.7,spread)*(1.-smoothstep(26.,90.,spread));
      float w=abs(wake-(spread*.323+.659*fold+.493*chop));
      float foamHead=1.-smoothstep(.24,1.26+spread*.073,w);
      float foamStern=smoothstep(6.,12.,abaft)*(1.-smoothstep(1.11,3.69+spread*.032,wake));
      foam=max(foam,(foamHead+.87*foamStern)*lip*(.477+.513*bubbles));
    }
    colour=mix(colour,froth*(.476+.524*shadow),foam);
    colour*=1.-.313*smoothstep(0.,1.,storm);
    gl_FragColor=vec4(air(colour,d,0.,eye),1.);
  }
`

export function norseWater(root:Group,shore:Uint8Array<ArrayBuffer>,water:WaterFinish,light:Lighting){
  const surf=new DataTexture(shore,shelfWidth,shelfHeight,RGFormat)
  surf.name='Hustadvika · Sentinel-2 shoals and tidal distance'
  surf.magFilter=surf.minFilter=LinearFilter
  surf.needsUpdate=true
  const focus=new Vector2()
  const material=new ShaderMaterial({
    vertexShader,fragmentShader,
    lights:true,
    uniforms:{...UniformsUtils.clone(UniformsLib.lights),...water.optics,...light.uniforms,surf:{value:surf},focus:{value:focus}},
  })
  let fine=true
  const mesh=new Mesh(oceanGrid(96),material)
  mesh.name='Norwegian Sea · westerly swell'
  mesh.receiveShadow=true
  mesh.frustumCulled=false
  root.add(mesh)
  return {
    update(x:number,z:number,high:boolean){
      focus.set(x,z)
      if(fine===high)return
      fine=high
      mesh.geometry.dispose()
      mesh.geometry=oceanGrid(fine?96:54)
    },
    dispose(){
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      surf.dispose()
    },
  }
}

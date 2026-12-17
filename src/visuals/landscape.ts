import {
  BufferAttribute, BufferGeometry, DataTexture, FloatType, Mesh, MeshLambertMaterial, RedFormat, RGBAFormat, Vector2, type Scene,
} from 'three'
import type { Grade } from '../map/grade'
import { mountainHaze } from './aerial'

/** Concentric dyadic grids share vertices at every resolution change. The
 * inner ring resolves a metre-wide switchback cell. Farther rings step out
 * to sixteen kilometres without subdividing the entire DEM at that density. */
export function terrainRings(first=1,half=36) {
  const vertices:number[]=[],indices:number[]=[],used=new Map<number,number>()
  function index(x:number,z:number){
    const key=x+z*65536
    const seen=used.get(key)
    if(seen!==undefined)return seen
    const i=vertices.length/2
    vertices.push(x,z)
    used.set(key,i)
    return i
  }
  for(let step=first;step<=256;step*=2) {
    const cut=step>first?half*.5:0
    for(let j=-half;j<half;j++)for(let i=-half;i<half;i++){
      if(i>=-cut && i<cut && j>=-cut && j<cut)continue
      const x=i*step,z=j*step
      const a=index(x,z),b=index(x,z+step),c=index(x+step,z+step),d=index(x+step,z)
      const left=cut && i===cut && j>=-cut && j<cut
      const right=cut && i===-cut-1 && j>=-cut && j<cut
      const top=cut && j===cut && i>=-cut && i<cut
      const bottom=cut && j===-cut-1 && i>=-cut && i<cut
      if(!left&&!right&&!top&&!bottom) {
        // Same diagonal as Grade, hence the exact rendered roadbed.
        indices.push(a,b,d,b,c,d)
        continue
      }
      const loop=[a]
      if(left)loop.push(index(x,z+step/2))
      loop.push(b)
      if(bottom)loop.push(index(x+step/2,z+step))
      loop.push(c)
      if(right)loop.push(index(x+step,z+step/2))
      loop.push(d)
      if(top)loop.push(index(x+step/2,z))
      const mid=index(x+step/2,z+step/2)
      for(let k=0;k<loop.length;k++)indices.push(loop[k],loop[(k+1)%loop.length],mid)
    }
  }
  return {vertices:Float32Array.from(vertices),indices}
}

const saturate=(v:number)=>Math.max(0,Math.min(1,v))
function sampleFar(grid:Float32Array,x:number,z:number){
  const u=Math.max(.001,Math.min(175.999,x/96+88)),v=Math.max(.001,Math.min(175.999,z/96+88))
  const i=u|0,j=v|0,k=j*177+i
  const a=u-i,b=v-j
  return (grid[k]*(1-a)+grid[k+1]*a)*(1-b)+(grid[k+177]*(1-a)+grid[k+178]*a)*b
}

/** Road chart coordinates are invariant across floating origin changes. */
export function landscapeY(grade:Grade,x:number,z:number) {
  const q=grade.relief!
  const r=Math.max(Math.abs(x),Math.abs(z))
  const weight=saturate((r-1600)/590)
  const k=grade.step/8
  const h=weight<1?grade.ground(grade.lowX+(2048+x)*k,grade.lowZ+(2048+z)*k):0
  if(!weight)return h
  const t=weight*weight*(3-2*weight)
  return h+(sampleFar(q.range,x,z)-h)*t
}

const rockNoise=/*glsl*/`
  float rnd(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1141,.1069,.0973));
    q+=dot(q,q.yzx+19.32);
    return fract((q.x+q.z)*q.y);
  }
  float earth(vec2 p){
    vec2 cell=floor(p),f=fract(p);
    vec2 u=f*f*(3.-2.*f);
    return mix(mix(rnd(cell),rnd(cell+vec2(1.,0.)),u.x),
      mix(rnd(cell+vec2(0.,1.)),rnd(cell+1.),u.x),u.y);
  }
`

/** Immutable maps for vertex sampling. X/Z gradients are prefiltered once,
 * so the lighting doesn't breathe when a cell changes LOD. Use texelFetch
 * instead of assuming a device supports linearly filtered float textures. */
function field(data:Float32Array,step:number,clearance?:Uint8Array) {
  const n=Math.sqrt(data.length), packed=new Float32Array(4*data.length)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=i+n*j
    packed[4*k]=data[k]
    packed[4*k+1]=clearance?.[k]??255
    packed[4*k+2]=i===0||i===n-1?0:(data[k-1]-data[k+1])/(step*2)
    packed[4*k+3]=j===0||j===n-1?0:(data[k-n]-data[k+n])/(step*2)
  }
  const map=new DataTexture(packed,n,n,RGBAFormat,FloatType)
  map.needsUpdate=true
  return map
}
function surveyMaps(grade:Grade){
  const {floor,clearance,range,inset}=grade.relief!
  const local=field(floor,8,clearance)
  const horizon=field(range,96)
  // All switchback vertices are integral in the inset, including LOD stitches.
  // R32F retains 1/32 m precision on devices that relax mediump integer math.
  const pass=inset?new DataTexture(Float32Array.from(inset.levels,h=>h/32),inset.width,inset.height,RedFormat,FloatType):undefined
  if(pass)pass.needsUpdate=true
  const focus=new Vector2()
  return {
    uniforms:{uSurvey:{value:local},uRange:{value:horizon},uInset:{value:pass},uFocus:{value:focus}},
    focus,
    dispose(){local.dispose();horizon.dispose();pass?.dispose()},
  }
}

const displace=/*glsl*/`
  uniform highp sampler2D uSurvey, uRange, uInset;
  uniform vec2 uFocus;
  varying vec4 vHabitat;
  varying float vGrade;
  vec4 interpolateField(highp sampler2D grid, vec2 at) {
    ivec2 ij=ivec2(floor(at));
    vec2 uv=fract(at);
    vec4 b=texelFetch(grid,ij+ivec2(1,0),0), c=texelFetch(grid,ij+ivec2(0,1),0);
    if(uv.x+uv.y<=1.) {
      return texelFetch(grid,ij,0)*(1.-uv.x-uv.y)+b*uv.x+c*uv.y;
    }
    return texelFetch(grid,ij+1,0)*(uv.x+uv.y-1.)+b*(1.-uv.y)+c*(1.-uv.x);
  }
  vec4 sampleSurvey(vec2 p) {
    float reach=max(abs(p.x),abs(p.y));
    vec4 result=vec4(0.,255.,0.,0.);
    if(reach<2048.) {
      result=interpolateField(uSurvey,p/8.+256.);
      #ifdef SWITCHBACKS
        ivec2 coord=ivec2(p)+ivec2(176,320);
        if(all(greaterThanEqual(coord,ivec2(0))) && all(lessThan(coord,textureSize(uInset,0)))) {
          float fine=texelFetch(uInset,coord,0).r;
          if(fine> -1000.)result.x=fine;
        }
      #endif
    }
    if(reach>1590.) {
      vec4 farField=interpolateField(uRange,clamp(p/96.+88.,.001,175.999));
      // Where the highway meets level ground keep the space below the
      // actual car clear. Preserve the mountain chain farther away.
      float edge=max(abs(uFocus.x),abs(uFocus.y));
      float w=smoothstep(1590.,2180.,reach)*(1.-smoothstep(1100.,1600.,edge)*(1.-smoothstep(370.,1280.,length(position.xz))));
      result=mix(result,farField,w);
    }
    #ifndef SWITCHBACKS
      result.x-=smoothstep(1550.,1910.,reach)*(1.-smoothstep(-530.,-260.,p.x))*4.;
    #endif
    return result;
  }
`

function earthMaterial(coast:boolean,maps:ReturnType<typeof surveyMaps>) {
  const m=new MeshLambertMaterial()
  m.name=coast?'Pacific headlands · sandstone':'Nikkō · wooded ravines'
  m.customProgramCacheKey=()=>coast?'coastal-earth':'forest-earth'
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,maps.uniforms)
    s.vertexShader=(coast?'':'#define SWITCHBACKS\n')+displace+s.vertexShader
      .replace('#include <beginnormal_vertex>',`
        vec2 landPoint=position.xz+uFocus;
        vec4 site=sampleSurvey(landPoint);
        vec3 objectNormal=normalize(vec3(site.z,1.,site.w));
        vGrade=objectNormal.y;
        vHabitat=vec4(landPoint,site.xy);`)
      .replace('#include <begin_vertex>',`
        float extent=max(abs(position.x),abs(position.z));
        float drop=(1.-smoothstep(12.,24.,site.y))*clamp((extent-34.)*.009,0.,4.);
        vec3 transformed=vec3(position.x,site.x-.054-drop,position.z);`)
      .replace('#include <project_vertex>',`#include <project_vertex>
        gl_Position.z=min(gl_Position.z,gl_Position.w*.999993);`)
    s.fragmentShader=(coast?'#define PACIFIC\n':'')+'varying vec4 vHabitat; varying float vGrade;\n'+rockNoise+s.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        float alt=vHabitat.z;
        vec2 land=vHabitat.xy;
        float broad=earth(land*.0081+7.);
        float colony=earth(land*.055+1.85*broad);
        float bush=earth(land*.427);
        float grain=earth(land*3.27+alt*.12);
        float coverage=smoothstep(.0,1.,vHabitat.w*.1);
        float ridge=smoothstep(.05,.29,1.-vGrade+(bush-.5)*.086);
        vec2 rockPlane=vec2(land.x*.34-land.y*.25,alt*.51+land.x*.23+bush*.3);
        float vein=earth(rockPlane*.28)*.62+earth(rockPlane*2.4)*.38;
        #ifdef PACIFIC
          vec3 dry=mix(vec3(.24,.159,.063),vec3(.47,.361,.16),bush*.67+colony*.33);
          vec3 shrub=mix(vec3(.048,.072,.032),vec3(.192,.221,.074),bush);
          vec3 turf=mix(dry,shrub,smoothstep(.36,.7,.58*colony+.48*broad+.09*bush));
          vec3 stone=mix(vec3(.075,.058,.047),vec3(.43,.355,.273),vein);
          vec3 soil=mix(vec3(.193,.144,.086),turf,coverage);
          soil=mix(soil,stone,ridge);
          soil=mix(stone*.46,soil,smoothstep(1.2,9.,alt));
        #else
          float autumn=smoothstep(.32,.74,colony*.42+broad*.48+bush*.28);
          vec3 canopy=mix(vec3(.027,.069,.034),vec3(.39,.132,.03),autumn);
          canopy=mix(canopy,vec3(.172,.197,.042),smoothstep(.57,.85,grain*.2+bush*.35+colony*.54));
          vec3 stone=mix(vec3(.04,.043,.037),vec3(.176,.151,.125),vein);
          vec3 soil=mix(vec3(.059,.052,.032),canopy,coverage);
          soil=mix(soil,stone,ridge*.8);
          soil=mix(soil,vec3(.49,.53,.49),smoothstep(1160.,1330.,alt+37.*bush)*smoothstep(.42,.91,vGrade));
        #endif
        soil*=.74+.38*grain+.18*bush;
        diffuseColor.rgb*=soil*mix(.65,1.,smoothstep(.0,6.3,vHabitat.w));`)
      .replace('#include <fog_fragment>',mountainHaze)
  }
  return m
}

/** The player moves the rings; rebuilding a 45,000-vertex normal buffer
 * every thirty metres is unnecessary. A rebase changes only two transforms. */
export class Landscape {
  private mesh?:Mesh<BufferGeometry,MeshLambertMaterial>
  private readonly maps:ReturnType<typeof surveyMaps>
  private high?:boolean
  readonly survey
  constructor(private scene:Scene,private grade:Grade) {
    this.survey=grade.relief!
    this.maps=surveyMaps(grade)
  }
  rebase(grade:Grade){this.grade=grade}
  private build(high:boolean) {
    this.high=high
    const {vertices,indices}=terrainRings(this.survey.inset?1:4,high?40:28)
    const ground=new BufferGeometry(),p=new Float32Array(3*vertices.length/2)
    for(let i=0,k=0;i<vertices.length;i+=2,k+=3){
      p[k]=vertices[i]
      p[k+2]=vertices[i+1]
    }
    ground.setAttribute('position',new BufferAttribute(p,3))
    ground.setIndex(indices)
    if(this.mesh) {
      this.mesh.geometry.dispose()
      this.mesh.geometry=ground
      return
    }
    this.mesh=new Mesh(ground,earthMaterial(this.survey.id==='bixby',this.maps))
    this.mesh.name='Terrain · stitched LOD rings'
    this.mesh.frustumCulled=false
    this.mesh.receiveShadow=true
    this.mesh.layers.enable(1)
    this.scene.add(this.mesh)
  }
  update(x:number,z:number,high:boolean) {
    if(this.high!==high||!this.mesh)this.build(high)
    const grade=this.grade,k=grade.step/8
    const ax=grade.lowX+2048*k,az=grade.lowZ+2048*k
    const u=(x-ax)/k,v=(z-az)/k,p=this.maps.focus
    if(Math.abs(u-p.x)>18 || Math.abs(v-p.y)>18)p.set(Math.round(u/16)*16,Math.round(v/16)*16)
    this.mesh!.position.set(ax+p.x*k,0,az+p.y*k)
    this.mesh!.scale.set(k,1,k)
  }
  dispose() {
    this.maps.dispose()
    if(!this.mesh)return
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh=undefined
  }
}
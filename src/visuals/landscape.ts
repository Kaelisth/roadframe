import {
  BufferAttribute, BufferGeometry, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, RedFormat, RGBAFormat, Vector2, type Scene,
} from 'three'
import cliff from '../data/scans/strata.jpg'
import granite from '../data/scans/granite.jpg'
import alpineLayer from '../data/relief/icefield.jpg'
import soil from '../data/scans/aggregate.jpg'
import { lakeSurface, misakaAir, snowMask } from './volcano'
import { TerrainView } from './terrainView'
import { CloudShadow, uplight } from './march'
import { SoilShade } from './soilShade'
import { finish } from './finish'
import { deposits, earthColor, earthRelief, mineral } from './strata'
import type { LightingPreset } from './atmosphere'
import { FIELD_SIZE, type HeadlandMesh } from '../map/terrainDecode'
import type { Grade } from '../map/grade'
import { mountainHaze } from './aerial'

/** Concentric dyadic grids share vertices at every resolution change. The
 * inner ring resolves a metre-wide switchback cell. Farther rings step out
 * to sixteen kilometres without subdividing the entire DEM at that density. */
export function terrainRings(first=1,half=36,hollow=false) {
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
    const cut=step>first||hollow?half*.5:0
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

/** Join the laser-derived irregular mesh and two outer DEM rings by
 * index. The 64 m boundary step is part of the survey format. Sharing
 * vertices avoids skirts and opposing roundoff on the waterline. */
export function headlands(survey:HeadlandMesh){
  const ring=terrainRings(128,32,true)
  const lookup=new Map<number,number>()
  const hash=(x:number,z:number)=>x+z*16384
  const positions=new Float32Array(survey.vertices.length+3*ring.vertices.length/2)
  positions.set(survey.vertices)
  let n=survey.vertices.length/3
  for(let i=0;i<n;i++){
    const x=positions[i*3],z=positions[i*3+2]
    if(Math.max(Math.abs(x),Math.abs(z))===2048)lookup.set(hash(x,z),i)
  }
  const remap=new Uint32Array(ring.vertices.length/2)
  for(let i=0;i<remap.length;i++){
    const x=ring.vertices[i*2],z=ring.vertices[i*2+1]
    if(Math.max(Math.abs(x),Math.abs(z))===2048){
      const j=lookup.get(hash(x,z))
      if(j===undefined)throw Error('Missing headland survey seam')
      remap[i]=j
    }else{
      positions[n*3]=x
      positions[n*3+2]=z
      remap[i]=n++
    }
  }
  const indices=new (n>65534?Uint32Array:Uint16Array)(survey.indices.length+ring.indices.length)
  indices.set(survey.indices)
  for(let i=0;i<ring.indices.length;i++)indices[survey.indices.length+i]=remap[ring.indices[i]]
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(positions.subarray(0,n*3),3))
  g.setIndex(new BufferAttribute(indices,1))
  g.computeVertexNormals()
  return g
}

function clipmap(step:number,half:number){
  const {vertices,indices}=terrainRings(step,half)
  const g=new BufferGeometry(),p=new Float32Array(3*vertices.length/2)
  for(let i=0,k=0;i<vertices.length;i+=2,k+=3){
    p[k]=vertices[i]
    p[k+2]=vertices[i+1]
  }
  g.setAttribute('position',new BufferAttribute(p,3))
  g.setIndex(indices)
  return g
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
function surveyMaps(grade:Grade,cloud:CloudShadow){
  const {floor,clearance,range,inset,alps}=grade.relief!
  const shade=new SoilShade()
  const local=field(floor,grade.relief!.mesas?16:alps?12:8,clearance)
  const horizon=field(range,grade.relief!.mesas?128:96)
  // All switchback vertices are integral in the inset, including LOD stitches.
  // R32F retains 1/32 m precision on devices that relax mediump integer math.
  const pass=inset&&!alps?new DataTexture(Float32Array.from(inset.levels,h=>h/32),inset.width,inset.height,RedFormat,FloatType):undefined
  if(pass)pass.needsUpdate=true
  const habitat=new DataTexture(grade.relief!.ecology,FIELD_SIZE,FIELD_SIZE)
  habitat.name='Canopy, reflectance and horizon visibility'
  habitat.magFilter=LinearFilter
  habitat.minFilter=LinearMipmapLinearFilter
  habitat.generateMipmaps=true
  habitat.needsUpdate=true
  const massif=alps?finish(alpineLayer,'SWISSIMAGE · Furka lithology and glacier boundaries'):undefined
  const snow=grade.relief!.lakeshore?snowMask(grade.relief!.lakeshore):undefined
  const grain=mineral()
  const cliffDetail=finish(grade.relief?.inset?granite:cliff,'Stone · mineral planes')
  const verge=finish(soil,'Earth · coarse grit')
  const focus=new Vector2()
  return {
    uniforms:{uCloudBase:cloud.uCloudBase,uLightSlope:cloud.uLightSlope,uHumidity:cloud.uHumidity,
      uSoilShade:shade.map,uSoilFrame:shade.frame,uSurvey:{value:local},uRange:{value:horizon},uInset:{value:pass},uFocus:{value:focus},uLaser:{value:false},
      uStrata:cliffDetail.map,uGrit:verge.map,uStrataReady:cliffDetail.ready,uGritReady:verge.ready,
      uMassif:massif?.map??{value:null},uMassifReady:massif?.ready??{value:false},
      uSnow:{value:snow??null},uHabitat:{value:habitat},uMineral:{value:grain},uLightCycle:{value:0},uLandHigh:{value:true}},
    focus,shade,
    enable(high:boolean){if(!high)shade.release();massif?.enable(high);cliffDetail.enable(high);verge.enable(high)},
    dispose(){shade.release();snow?.dispose();massif?.dispose();cliffDetail.dispose();verge.dispose();local.dispose();horizon.dispose();pass?.dispose();habitat.dispose();grain.dispose()},
  }
}

const displace=/*glsl*/`
  uniform highp sampler2D uSurvey, uRange, uInset;
  uniform vec2 uFocus;
  uniform bool uLaser;
  varying vec4 vHabitat;
  varying float vGrade;
  varying vec3 vSlope;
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
      float w=smoothstep(1590.,2180.,reach)*(1.-smoothstep(1100.,1600.,edge)*(1.-smoothstep(370.,1280.,length(position.xz-(uLaser?uFocus:vec2(0.))))));
      result=mix(result,farField,w);
    }
    #ifndef SWITCHBACKS
      result.x-=smoothstep(1550.,1910.,reach)*(1.-smoothstep(-530.,-260.,p.x))*4.;
    #endif
    return result;
  }
`

function valley(data:HeadlandMesh) {
  const mesh=new BufferGeometry()
  mesh.setAttribute('position',new BufferAttribute(data.vertices,3))
  mesh.setIndex(new BufferAttribute(data.indices,1))
  mesh.computeVertexNormals()
  return mesh
}

const desertAir=/*glsl*/`
  #ifdef USE_FOG
    // Cliffs at ten to twenty kilometres subtend only a few degrees.
    // A dry plateau exhibits far less extinction than a humid coastal city.
    float d=max(0.,vFogDepth);
    float opticalPath=max(0.,fogDensity-.00305)*.76+.0125*fogDensity;
    float veil=1.-exp(-d*opticalPath);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,veil);
  #endif
`

const mountainAir=/*glsl*/`
  #ifdef USE_FOG
    float depth=max(0.,vFogDepth);
    float haze=depth*(.034*fogDensity+.72*max(0.,fogDensity-.00305));
    vec3 scatter=mix(fogColor,vec3(.235,.395,.617),uLightCycle>.5?.63:0.);
    scatter=mix(scatter,fogColor,smoothstep(1800.,14150.,depth));
    gl_FragColor.rgb=mix(gl_FragColor.rgb,scatter,1.-exp(-haze));
  #endif
`

function earthMaterial(coast:boolean,desert:boolean,alpine:boolean,maps:ReturnType<typeof surveyMaps>) {
  const fuji=!!maps.uniforms.uSnow.value
  const fixed=fuji||alpine||desert
  const span=fuji?2048:alpine?3072:4096
  const pitch=span/256
  const m=new MeshLambertMaterial()
  m.name=fuji?'Fuji · north face and forest':alpine?'Furka · crystalline Alps':desert?'Monument Valley · red beds':coast?'Pacific headlands · sandstone':'Nikkō · wooded ravines'
  m.customProgramCacheKey=()=>fuji?'fuji-earth':alpine?'alpine-earth':desert?'mesa-earth':coast?'coastal-earth':'forest-earth'
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,maps.uniforms)
    s.vertexShader=(coast||fixed?'':'#define SWITCHBACKS\n')+displace+s.vertexShader
      .replace('#include <beginnormal_vertex>',`
        vec2 landPoint=position.xz+(uLaser?vec2(0.):uFocus);
        ${fixed?`vec4 site=vec4(position.y,255.,0.,0.);
        float radius=max(abs(landPoint.x),abs(landPoint.y));
        vec3 objectNormal=normal;
        if(radius<${span}.){
          site.y=interpolateField(uSurvey,landPoint/${pitch}.+256.).y;
        }else{
          // At the exit use the same regular apron triangles as the
          // driving surface. Farther away keep the measured skyline.
          vec4 halo=interpolateField(uRange,clamp(landPoint/${pitch*8}.+88.,.001,175.999));
          float weight=1.-smoothstep(${fuji?'490.,1540.':'800.,2830.'},length(landPoint-uFocus));
          site.x=mix(site.x,halo.x,weight);
          objectNormal=normalize(mix(normal,vec3(halo.z,1.,halo.w),weight));
        }`:`vec4 site=sampleSurvey(landPoint);
        vec3 objectNormal=normalize(vec3(site.z,1.,site.w));
        if(uLaser){
          float scan=1.-smoothstep(1450.,1696.,max(abs(landPoint.x),abs(landPoint.y)));
          site.x=mix(site.x,position.y,scan);
          objectNormal=normalize(mix(objectNormal,normal,.91*scan));
        }
        `}
        vGrade=objectNormal.y;
        vSlope=objectNormal;
        vHabitat=vec4(landPoint,site.xy);`)
      .replace('#include <begin_vertex>',`
        vec2 localPoint=landPoint-uFocus;
        float extent=max(abs(localPoint.x),abs(localPoint.y));
        float drop=(1.-smoothstep(12.,24.,site.y))*clamp((extent-34.)*.009,0.,4.);
        if(uLaser && max(abs(landPoint.x),abs(landPoint.y))<1480.)drop*=.08;
        ${fixed?'drop=0.;':''}
        vec3 transformed=vec3(position.x,site.x-.054-drop,position.z);`)
      .replace('#include <project_vertex>',`#include <project_vertex>
        ${fixed?`// Preserve increasing depths even beyond the urban far plane.
        gl_Position.z=min(gl_Position.z,gl_Position.w*.999992-.344);`:
        'gl_Position.z=min(gl_Position.z,gl_Position.w*.999993);'}`)
    s.fragmentShader=(fuji?'#define FUJI\n':alpine?'#define ALPINE\n':desert?'#define COLORADO\n':coast?'#define PACIFIC\n':'')+deposits+uplight+s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n'+earthColor)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n'+earthRelief)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float shadow=cloudShadow(vViewPosition);
        reflectedLight.directDiffuse*=(.11+.89*openSky)*(1.-.82*shadow);
        reflectedLight.indirectDiffuse*=vec3(1.)-vec3(.194,.139,.064)*shadow;`)
      .replace('#include <fog_fragment>',fuji?misakaAir:alpine?mountainAir:desert?desertAir:mountainHaze)
  }
  return m
}

/** The player moves the rings; rebuilding a 45,000-vertex normal buffer
 * every thirty metres is unnecessary. A rebase changes only two transforms. */
export class Landscape {
  private mesh?:Mesh<BufferGeometry,MeshLambertMaterial>
  private sectors?:TerrainView
  private lake?:ReturnType<typeof lakeSurface>
  private readonly maps:ReturnType<typeof surveyMaps>
  private high?:boolean
  readonly survey
  constructor(private scene:Scene,private grade:Grade,cloud=new CloudShadow()) {
    this.survey=grade.relief!
    this.maps=surveyMaps(grade,cloud)
  }
  prepareView(camera:import('three').Camera){
    if(this.mesh)this.sectors?.prepare(this.mesh,camera)
  }
  setLake(material?:MeshLambertMaterial){
    if(!this.mesh||!this.survey.volcano||!material)return
    if(!this.lake){
      this.lake=lakeSurface(material)
      this.scene.add(this.lake)
    }
    this.lake.position.copy(this.mesh.position)
    this.lake.scale.copy(this.mesh.scale)
  }
  get shade(){return this.maps.shade}
  rebase(grade:Grade){this.grade=grade}
  private build(high:boolean) {
    this.high=high
    this.maps.enable(high)
    // Both qualities share the measured skyline. A preset change swaps
    // surface detail without moving the silhouette or reallocating the TIN.
    const mesas=this.survey.mesas??this.survey.alps??this.survey.volcano
    if(mesas && this.mesh)return
    const scan=high?this.survey.coast:undefined
    this.maps.uniforms.uLaser.value=!!scan || !!mesas
    const ground=mesas?valley(mesas):scan?headlands(scan):clipmap(this.survey.inset?1:4,high?40:28)
    if(this.mesh) {
      this.mesh.geometry.dispose()
      this.mesh.geometry=ground
      return
    }
    this.mesh=new Mesh(ground,earthMaterial(this.survey.id==='bixby',!!this.survey.mesas,!!this.survey.alps,this.maps))
    if(mesas){
      this.sectors=new TerrainView(mesas,this.survey.volcano?2048:this.survey.alps?3072:4096)
      this.sectors.attach(this.mesh)
    }
    this.mesh.name=this.survey.volcano?'Fuji · north face and Misaka Mountains':this.survey.alps?'Furka Pass · swissALTI3D and Rhône headwaters':mesas?'US 163 · mesas and valley floor':'Terrain · stitched LOD rings'
    this.mesh.frustumCulled=false
    this.mesh.receiveShadow=true
    this.mesh.layers.enable(1)
    this.scene.add(this.mesh)
  }
  update(x:number,z:number,high:boolean,preset:LightingPreset='day') {
    this.maps.uniforms.uLightCycle.value=preset==='day'?1:preset==='dusk'?-1:0
    this.maps.uniforms.uLandHigh.value=high
    if(this.high!==high||!this.mesh)this.build(high)
    const grade=this.grade,k=grade.step/(this.survey.mesas?16:this.survey.alps?12:8)
    const ax=grade.lowX+grade.step*grade.n*.5,az=grade.lowZ+grade.step*grade.n*.5
    const u=(x-ax)/k,v=(z-az)/k,p=this.maps.focus
    if(Math.abs(u-p.x)>18 || Math.abs(v-p.y)>18)p.set(Math.round(u/16)*16,Math.round(v/16)*16)
    if(this.maps.uniforms.uLaser.value)this.mesh!.position.set(ax,0,az)
    else this.mesh!.position.set(ax+p.x*k,0,az+p.y*k)
    this.mesh!.scale.set(k,1,k)
  }
  dispose() {
    this.sectors=undefined
    this.lake?.removeFromParent()
    this.lake?.geometry.dispose()
    this.lake=undefined
    this.maps.dispose()
    if(!this.mesh)return
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh=undefined
  }
}
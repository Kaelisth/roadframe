import { gate } from '../map/marin'
import { goldenGateSea } from './waterOptics'
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, Vector3 } from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { atmospheres, composeAtmosphere, type LightingPreset, type WeatherKind } from './atmosphere'
import heights from '../data/ridges.bin?url&inline'

/** Local terrain sampled in metres from the Mapzen elevation service.
 * Samples are numeric elevations, not a painted backdrop. The same tracts of
 * land are seen looking backwards, from nearby roads and in the water mirror. */
export function reliefGrid(region:'gate'|'fuji') {
  const bytes=Uint8Array.from(atob(heights.slice(heights.indexOf(',')+1)),c=>c.charCodeAt(0))
  const data=new DataView(bytes.buffer)
  const offset=region==='gate'?0:20+data.getUint16(16,true)**2*2
  const lat=data.getFloat64(offset,true), lon=data.getFloat64(offset+8,true)
  const n=data.getUint16(offset+16,true), step=data.getUint16(offset+18,true)
  const xyz=new Float32Array(n*n*3)
  const indices=new Uint16Array(6*(n-1)**2)
  let cursor=0
  for (let z=0;z<n;z++) for (let x=0;x<n;x++) {
    const i=x+n*z
    xyz[3*i]=(x-(n>>1))*step
    xyz[3*i+1]=data.getInt16(offset+20+2*i,true)
    xyz[3*i+2]=(z-(n>>1))*step
    if (x===n-1||z===n-1) continue
    indices[cursor++]=i
    indices[cursor++]=i+n
    indices[cursor++]=i+1
    indices[cursor++]=i+n
    indices[cursor++]=i+n+1
    indices[cursor++]=i+1
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(xyz,3))
  geometry.setIndex(new BufferAttribute(indices,1))
  geometry.computeVertexNormals()
  return {lat,lon,n,step,geometry}
}

function mountainMaterial(fuji:boolean,marine:boolean) {
  return new ShaderMaterial({
    defines:marine?{MARIN_COAST:1}:{},
    uniforms:{
      chartOrigin:{value:new Vector3()},
      datum:{value:fuji?842:60}, sea:{value:fuji?833:0}, haze:{value:new Color()},
      towardSun:{value:new Vector3()}, night:{value:1}, dusk:{value:0}, storm:{value:0},
    },
    side:DoubleSide,
    vertexShader:/*glsl*/`
      varying vec3 slope, ridge, waterEye;
      varying float distanceM;
      uniform float datum, sea;
      uniform vec3 chartOrigin;
      #ifdef MARIN_COAST
        varying float chartRadius;
      #endif
      void main(){
        slope=normal;
        ridge=position;
        vec3 p=(modelMatrix*vec4(position,1.)).xyz;
        float d=length(p.xz-cameraPosition.xz);
        distanceM=d;
        // The drivable area remains level. Beyond the simulation blend into
        // the surveyed terrain. No vertical exaggeration on distant peaks.
        #ifdef MARIN_COAST
          // The near coast has a separate 12 m survey. Cut the coarse
          // horizon against that chart, never relative to the moving eye.
          vec2 cell=abs(p.xz-chartOrigin.xz)/chartOrigin.y;
          chartRadius=max(cell.x,cell.y);
          p.y=mix(sea-145.,max(sea-.35,position.y),smoothstep(2250.,3040.,chartRadius))-datum;
        #else
          p.y=mix(sea-12.,max(sea-.3,position.y),smoothstep(380.,1150.,d))-datum;
        #endif
        vec3 eye=(viewMatrix*vec4(p,1.)).xyz;
        float r=length(eye), a=max(0.,r-560.);
        // Compress *distance along the viewing ray* only. Preserve bearing,
        // elevation angle and depth order without extending the 2.6 km frustum.
        waterEye=cameraPosition-p;
        #ifdef MARIN_COAST
          a=max(0.,r-1850.);
          float contraction=min(1.,(1850.+660.*a/(a+660.))/max(.01,r));
        #else
          float contraction=min(1.,(560.+1000.*a/(a+1200.))/max(.01,r));
        #endif
        gl_Position=projectionMatrix*vec4(eye,1.);
        gl_Position.z+=projectionMatrix[3][2]*(1./max(.00001,contraction)-1.);
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 slope, ridge, waterEye;
      varying float distanceM;
      uniform vec3 haze, towardSun;
      #ifdef MARIN_COAST
        varying float chartRadius;
      #endif
      uniform float night, dusk, storm, sea;
      ${goldenGateSea}
      float hill(vec2 p) {
        vec3 s=fract(vec3(p.xyx)*vec3(.2131,.1417,.1367));
        s+=dot(s,s.yzx+37.7);
        return fract((s.x+s.y)*s.z);
      }
      float wind(vec2 p) {
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(hill(i),hill(i+vec2(1,0)),u.x),mix(hill(i+vec2(0,1)),hill(i+1.),u.x),u.y);
      }
      void main() {
        #ifdef MARIN_COAST
          if(chartRadius<2710.)discard;
        #endif
        float d=distanceM;
        vec2 uv=ridge.xz;
        float h=ridge.y-sea;
        vec3 n=normalize(slope);
        float foliage=wind(uv*.021)*.58+wind(uv*.061)*.28+wind(uv*.14)*.14;
        float scree=wind(uv*.0036+foliage*.63);
        float rad=clamp(dot(n,towardSun),0.,1.);
        float diff=smoothstep(.04,.73,rad+.16*(scree-.5)+.09*(foliage-.5));
        float steep=1.-n.y;
        vec3 forest=mix(vec3(.017,.047,.04),vec3(.132,.186,.078),foliage);
        if (sea<1.) forest=mix(forest,vec3(.265,.226,.109),.67*smoothstep(.17,.76,scree));
        float alpine=smoothstep(1170.,1760.,h+scree*290.);
        vec3 rock=mix(vec3(.09,.091,.117),vec3(.255,.23,.24),scree*foliage);
        vec3 base=mix(forest,rock,max(alpine,smoothstep(.14,.46,steep)));
        // Erosion radiates down the flanks, away from the measured summit.
        vec2 cone=uv-vec2(-2233.,10353.);
        vec2 field=vec2(atan(cone.x,-cone.y)*29.,length(cone)*.00095);
        float vein=wind(field+scree*.61)*.56+wind(field*2.87+foliage)*.31+
          wind(field*5.21+.7*foliage)*.13;
        float face=smoothstep(.14,.73,vein+.1*foliage);
        base*=mix(1.,.5+.87*face,alpine);
        float snow=smoothstep(1720.,1960.,h+285.*scree+(vein-.42)*1080.-810.*steep);
        base=mix(base,vec3(.89,.96,1.)*(.45+.14*foliage+.62*face),snow);
        vec3 ambient=mix(vec3(.29,.45,.69),vec3(.18,.19,.31),dusk);
        vec3 key=mix(vec3(.98,.95,.89),vec3(1.26,.69,.43),dusk);
        vec3 color=base*(ambient+key*(.09+diff*.91));
        color=mix(color,base*vec3(.065,.114,.22)*(.64+.71*diff),night);
        float shore=1.-smoothstep(1.5,9.,h);
        vec3 bay=mix(vec3(.112,.235,.286),vec3(.13,.11,.148),dusk);
        color=mix(color,mix(bay,vec3(.019,.039,.067),night),shore);
        // Short bands of settlement lights around the lower foothills.
        float point=hill(floor(uv*.063));
        float lights=step(.966,point)*smoothstep(.29,.75,foliage)*(1.-smoothstep(30.,164.,h));
        color+=(1.-shore)*lights*(night+dusk*.32)*vec3(.91,.49,.22);
        float air=1.-exp(-d*(sea<1.?.00010:.000075));
        air*=1.-.58*smoothstep(85.,2720.,h);
        air=max(air,1.-smoothstep(430.,910.,d));
        air=mix(air,1.,storm);
        vec3 highHaze=mix(haze,haze*vec3(.59,.79,1.13),smoothstep(600.,7850.,d)*(1.-.72*dusk));
        if (sea>1.) {
          vec3 volcanic=mix(vec3(.041,.087,.17),vec3(.168,.099,.147),dusk)*(1.-.84*night);
          color=mix(color,volcanic,smoothstep(900.,3800.,d)*(1.-snow)*.55);
        }
        vec3 result=mix(color,highHaze,air);
        if(sea<1. && shore>.0)
          result=mix(result,strait(waterEye,haze,length(waterEye),dusk,night,storm),shore);
        gl_FragColor=vec4(result,1.);
      }`,
  })
}

export class Highlands {
  private readonly grid:ReturnType<typeof reliefGrid>
  readonly mesh:Mesh<BufferGeometry,ShaderMaterial>
  private lighting=''
  constructor(region:'gate'|'fuji',private marine=false) {
    this.grid=reliefGrid(region)
    this.mesh=new Mesh(this.grid.geometry,mountainMaterial(region==='fuji',marine))
    this.mesh.name=region==='fuji'?'Fuji and the Misaka Mountains':'Marin Headlands'
    this.mesh.layers.enable(1)
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=6
  }
  rebase(frame:LocalFrame) {
    const {lat,lon}=this.grid
    const origin=frame.toLocal(lon,lat)
    const k=frame.tileSize(0)/(WORLD_SIZE*Math.cos(lat*Math.PI/180))
    this.mesh.position.set(origin.x,0,origin.z)
    this.mesh.scale.set(k,1,k)
    if(this.marine){
      const centre=frame.toLocal(gate.lon,gate.lat)
      this.mesh.material.uniforms.chartOrigin.value.set(centre.x,frame.tileSize(0)/(WORLD_SIZE*Math.cos(gate.lat*Math.PI/180)),centre.z)
    }
  }
  light(preset:LightingPreset,weather:WeatherKind) {
    if (preset+weather===this.lighting) return
    this.lighting=preset+weather
    const u=this.mesh.material.uniforms
    u.haze.value.setHex(composeAtmosphere(preset,weather).background)
    u.towardSun.value.fromArray(atmospheres[preset].sunPosition).normalize()
    u.night.value=Number(preset==='night')
    u.dusk.value=Number(preset==='dusk')
    u.storm.value=weather==='fog'?1:weather==='rain'?.74:0
    this.mesh.visible=weather!=='fog'
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.material.dispose()
    this.mesh.geometry.dispose()
  }
}

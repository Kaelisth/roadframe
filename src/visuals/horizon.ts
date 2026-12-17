import { BoxGeometry, Color, InstancedMesh, Matrix4, type Scene, ShaderMaterial, Vector3 } from 'three'
import { DEPARTURES } from '../core/cities'
import { Grade } from '../map/grade'
import { WORLD_SIZE, LocalFrame } from '../core/geo'
import { atmospheres, composeAtmosphere, type LightingPreset, type WeatherKind } from './atmosphere'

const files=import.meta.glob<string>('../data/atlas/horizon/*.bin',{query:'?url&inline',import:'default',eager:true})

/** Distant skylines need neither windows with interiors nor balconies. The
 * measured height, bearing, width and depth still determine every silhouette. */
export function skylineMesh(key:string) {
  const url=files['../data/atlas/horizon/'+key+'.bin']
  if (!url) return
  const bytes=Uint8Array.from(atob(url.slice(url.indexOf(',')+1)),c=>c.charCodeAt(0))
  const grid=new DataView(bytes.buffer), material=new ShaderMaterial({
    uniforms:{
      horizon:{value:new Color()},sunlight:{value:new Vector3()},night:{value:1},dusk:{value:0},storm:{value:0},
    },
    vertexShader:/*glsl*/`
      varying vec3 coord, wall;
      varying float level;
      flat varying float distanceM, phase;
      void main() {
        vec3 dim=vec3(length(instanceMatrix[0].xyz),instanceMatrix[1].y,length(instanceMatrix[2].xyz));
        coord=position*dim;
        wall=normalize(mat3(instanceMatrix)*normal);
        vec3 a=(modelMatrix*instanceMatrix[3]).xyz;
        distanceM=length(a.xz-cameraPosition.xz);
        phase=fract(dot(instanceMatrix[3].xz,vec2(.123,.2593)));
        level=position.y+.5;
        vec3 v=(modelViewMatrix*instanceMatrix*vec4(position,1.)).xyz;
        float d=length(v),r=max(0.,d-560.);
        v*=min(1.,(560.+1000.*r/(r+1200.))/max(.01,d));
        gl_Position=projectionMatrix*vec4(v,1.);
        if (distanceM<410.) gl_Position=vec4(0.,0.,2.,1.);
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 coord,wall;
      varying float level;
      flat varying float distanceM,phase;
      uniform vec3 horizon,sunlight;
      uniform float night,dusk,storm;
      float room(vec2 p) {
        vec3 x=fract(p.xyx*vec3(.1041,.1124,.1675));
        x+=dot(x,x.yzx+18.42);
        return fract((x.x+x.y)*x.z);
      }
      void main() {
        float d=distanceM;
        vec3 base=mix(vec3(.137,.185,.227),vec3(.321,.302,.276),phase);
        float key=max(0.,dot(wall,sunlight));
        vec3 color=base*(vec3(.38,.46,.62)+mix(vec3(.85,.82,.76),vec3(1.15,.61,.29),dusk)*key);
        color=mix(color,base*vec3(.067,.12,.22),night)*(.65+level*.46);
        if (wall.y<.5) {
          vec2 facade=vec2(coord.x+coord.z,coord.y)*vec2(.3,.246);
          vec2 pitch=clamp(fwidth(facade),.03,1.);
          vec2 window=smoothstep(.09-pitch*.45,.18+pitch*.45,abs(fract(facade)-.5));
          float light=room(floor(facade)+phase*231.);
          float mask=window.x*window.y;
          color*=1.-.27*mask;
          vec3 emission=mix(vec3(.85,.52,.21),vec3(.25,.55,.92),phase);
          color+=emission*mask*smoothstep(.7,.94,light)*(.81*night+.39*dusk);
        }
        float haze=(1.-exp(-.000365*d))*(1.-.21*level);
        float blend=(1.-haze)*smoothstep(410.,630.,d)*(1.-storm);
        blend*=.07+.93*smoothstep(.01,.37,level);
        gl_FragColor=vec4(mix(horizon,color,blend),1.);
      }`,
  })
  const mesh=new InstancedMesh(new BoxGeometry(),material,grid.byteLength/14)
  mesh.name='Measured skyline · '+key
  mesh.layers.enable(1)
  mesh.frustumCulled=false
  mesh.renderOrder=5
  const site=DEPARTURES.find(d=>d.id===key)
  const relief=site&&Grade.at(new LocalFrame(site.lon,site.lat))
  const matrix=new Matrix4()
  for (let i=0;i<mesh.count;i++) {
    const v=(j:number)=>grid.getInt16(i*14+j*2,true)
    const x=v(0)*.5,z=v(1)*.5,w=v(2)*.25,d=v(3)*.25,yaw=v(4)/8000
    const bottom=v(5)*.5,top=v(6)*.5,c=Math.cos(yaw),s=Math.sin(yaw)
    matrix.set(w*c,0,d*s,x, 0,top-bottom,0,(top+bottom)*.5+(relief?.elevation(x,z)??0), -w*s,0,d*c,z, 0,0,0,1)
    mesh.setMatrixAt(i,matrix)
  }
  return mesh
}

export class Horizon {
  private mesh?:ReturnType<typeof skylineMesh>
  private key=''
  private mode=''
  constructor(private scene:Scene,private frame:LocalFrame) {}

  rebase() {
    const site=DEPARTURES.find(d=>d.id===this.key)
    if (!this.mesh||!site) return
    const anchor=this.frame.toLocal(site.lon,site.lat)
    const k=this.frame.tileSize(0)/(WORLD_SIZE*Math.cos(site.lat*Math.PI/180))
    this.mesh.position.set(anchor.x,0,anchor.z)
    this.mesh.scale.set(k,1,k)
  }

  update(key:string,x:number,z:number,preset:LightingPreset,weather:WeatherKind) {
    if (this.key!==key) {
      this.dispose()
      this.key=key
      this.mesh=skylineMesh(key)
      if (this.mesh) {
        this.scene.add(this.mesh)
        this.rebase()
      }
    }
    if (!this.mesh) return
    this.mesh.visible=weather!=='fog' && Math.hypot(this.mesh.position.x-x,this.mesh.position.z-z)<3550
    if (this.mode===preset+weather) return
    this.mode=preset+weather
    const u=this.mesh.material.uniforms
    u.horizon.value.setHex(composeAtmosphere(preset,weather).background)
    u.sunlight.value.fromArray(atmospheres[preset].sunPosition).normalize()
    u.dusk.value=Number(preset==='dusk')
    u.night.value=Number(preset==='night')
    u.storm.value=weather==='fog'?1:weather==='rain'?.64:0
  }

  dispose() {
    if (this.mesh) {
      this.mesh.removeFromParent()
      this.mesh.dispose()
      this.mesh.geometry.dispose()
      this.mesh.material.dispose()
      this.mesh=undefined
    }
    this.key=this.mode=''
  }
}

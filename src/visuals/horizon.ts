import { BoxGeometry, Color, DynamicDrawUsage, Frustum, type Camera, InstancedMesh, Matrix4, type Scene, ShaderMaterial, Vector3 } from 'three'
import { stationProjection, valleyAir } from './aerial'
import { DEPARTURES } from '../core/cities'
import { Grade } from '../map/grade'
import type { BuildingAtlas } from '../map/manhattan'
type Borough=NonNullable<Awaited<ReturnType<typeof import('./borough')['buildBorough']>>>
import { WORLD_SIZE, LocalFrame } from '../core/geo'
import { atmospheres, composeAtmosphere, type LightingPreset, type WeatherKind } from './atmosphere'

const files=import.meta.glob<string>('../data/atlas/horizon/*.bin',{query:'?url&inline',import:'default',eager:true})

/** Distant skylines need neither windows with interiors nor balconies. The
 * measured height, bearing, width and depth still determine every silhouette. */
export function skylineMesh(key:string) {
  const url=files['../data/atlas/horizon/'+key+'.bin']
  if (!url) return
  const bytes=Uint8Array.from(atob(url.slice(url.indexOf(',')+1)),c=>c.charCodeAt(0))
  const village=key==='fuji'
  const grid=new DataView(bytes.buffer), material=new ShaderMaterial({
    defines:key==='san-francisco'?{EAST_RIVER:1,INLET:1}:village?{KAWAGUCHI:1}:key==='tokyo'?{VALLEY:1}:key==='brooklyn'||key==='new-york'?{EAST_RIVER:1}:{},
    uniforms:{
      horizon:{value:new Color()},sunlight:{value:new Vector3()},night:{value:1},dusk:{value:0},storm:{value:0},optics:{value:.0035},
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
        vec3 p=position;
        #ifdef EAST_RIVER
          // Close the gap below the folded skyline. The real East
          // River lies five metres below the street datum.
          if(position.y<0. && instanceMatrix[3].y-dim.y*.5<.2)
            p.y-=6.1/max(1.,dim.y);
        #endif
        #ifdef KAWAGUCHI
          if(position.y>.0 && dim.y<18.){
            float narrow=dim.x<dim.z?abs(position.x):abs(position.z);
            p.y-=min(.35,.21*min(dim.x,dim.z)/dim.y)*narrow*2.;
            if(normal.y>.5){
              vec2 slope=dim.x<dim.z?vec2(sign(position.x),0.):vec2(0.,sign(position.z));
              wall=normalize(mat3(instanceMatrix)*vec3(slope.x*.42/dim.x,1./dim.y,slope.y*.42/dim.z));
            }
          }
        #endif
        vec3 v=(modelViewMatrix*instanceMatrix*vec4(p,1.)).xyz;
        #ifdef VALLEY
          ${stationProjection}
        #else
          float d=length(v),r=max(0.,d-560.);
          v*=min(1.,(560.+1000.*r/(r+1200.))/max(.01,d));
        #endif
        gl_Position=projectionMatrix*vec4(v,1.);
        #ifdef KAWAGUCHI
          // Here land uses the true perspective even at the horizon.
          // Clip the skyline in the same depth space as the mountains.
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
          gl_Position.z=min(gl_Position.z,gl_Position.w*.999992-.344);
          if(distanceM<1000.)gl_Position=vec4(0.,0.,2.,1.);
        #else
          if (distanceM<410.) gl_Position=vec4(0.,0.,2.,1.);
        #endif
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 coord,wall;
      varying float level;
      flat varying float distanceM,phase;
      uniform vec3 horizon,sunlight;
      uniform float night,dusk,storm,optics;
      float room(vec2 p) {
        vec3 x=fract(p.xyx*vec3(.1041,.1124,.1675));
        x+=dot(x,x.yzx+18.42);
        return fract((x.x+x.y)*x.z);
      }
      void main() {
        float d=distanceM;
        vec3 base=mix(vec3(.137,.185,.227),vec3(.321,.302,.276),phase);
        #ifdef KAWAGUCHI
          base=mix(vec3(.19,.154,.124),vec3(.42,.365,.291),phase);
          if(wall.y>.5)base=mix(vec3(.022,.029,.036),vec3(.106,.071,.057),phase);
        #endif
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
        #ifdef EAST_RIVER
          #ifdef INLET
            blend=exp(-.000248*d)*(.79+.14*level)*(1.-storm);
          #else
            blend=exp(-.00069*d)*(.74+.092*level)*(1.-storm);
          #endif
          blend*=.79+.21*smoothstep(.01,.37,level);
        #else
          blend*=.07+.93*smoothstep(.01,.37,level);
        #endif
        #ifdef KAWAGUCHI
          blend=exp(-.00024*d)*(1.-storm);
          color*=.69+.29*level;
        #endif
        #ifdef VALLEY
          ${valleyAir('d','optics')}
          blend=rfAir*(.89+.11*level);
        #endif
        gl_FragColor=vec4(mix(horizon,color,blend),1.);
      }`,
  })
  const mesh=new InstancedMesh(village?new BoxGeometry(1,1,1,2,1,2):new BoxGeometry(),material,grid.byteLength/14)
  mesh.name='Measured skyline · '+key
  mesh.layers.enable(1)
  mesh.frustumCulled=false
  mesh.renderOrder=5
  const site=DEPARTURES.find(d=>d.id===key)
  const relief=site&&Grade.at(new LocalFrame(site.lon,site.lat),key==='tokyo')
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

/** Strip empty streets at the horizon on the CPU. Keep one immutable set
 * of transforms and compact only when the visible set actually changes.
 * The camera can be a reflected or a telephoto view. The skyline depth
 * is folded by its shader, so only the lateral planes apply here. */
export function skylineView(mesh:NonNullable<ReturnType<typeof skylineMesh>>,village:boolean,borough?:()=>Borough|undefined){
  const matrix=new Matrix4(),frustum=new Frustum()
  const source=mesh.instanceMatrix.array.slice()
  const mask=new Uint8Array(mesh.count).fill(1)
  const spheres=new Float32Array(mesh.count*4)
  const replaced=new Uint8Array(mesh.count)
  const radius=village?999:409
  let surveyed=false
  for(let i=0;i<mask.length;i++){
    const k=i*16
    spheres.set([source[k+12],source[k+13],source[k+14],
      Math.hypot(source[k],source[k+2],source[k+5],source[k+8],source[k+10])*.55+1],i*4)
  }
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  return (camera:Camera)=>{
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(matrix)
    const k=mesh.scale.x,x0=(camera.matrixWorld.elements[12]-mesh.position.x)/k
    const z0=(camera.matrixWorld.elements[14]-mesh.position.z)/k,min=radius*radius/(k*k)
    let dirty=false
    const measured=borough?.()
    if(measured&&!surveyed){
      for(let i=0;i<mask.length;i++){
        const j=i*16
        replaced[i]=Number(measured.covers(source[j+12],source[j+14],source[j+13]+source[j+5]*.5))
      }
      surveyed=true
    }
    for(let i=0;i<mask.length;i++){
      const x=spheres[i*4],y=spheres[i*4+1],z=spheres[i*4+2],r=spheres[i*4+3]
      let pass=!replaced[i]&&(x-x0)*(x-x0)+(z-z0)*(z-z0)>=min?1:0
      if(pass)for(let j=0;j<4;j++){
        const p=frustum.planes[j],n=p.normal
        if(n.x*x+n.y*y+n.z*z+p.constant< -r){pass=0;break}
      }
      if(mask[i]!==pass){mask[i]=pass;dirty=true}
    }
    if(!dirty)return
    const buffer=mesh.instanceMatrix
    let n=0
    for(let i=0;i<mask.length;i++){
      if(!mask[i])continue
      for(let j=0;j<16;j++)buffer.array[n++]=source[16*i+j]
    }
    mesh.count=n/16
    buffer.clearUpdateRanges()
    if(n){buffer.addUpdateRange(0,n);buffer.needsUpdate=true}
  }
}

export class Horizon {
  private cull?:ReturnType<typeof skylineView>
  private high=true
  private borough?:Borough
  private building?:AbortController

  prepareView(camera:Camera){
    if(!this.mesh?.visible)return
    const fog=this.scene.fog
    if(fog && 'density' in fog)this.mesh.material.uniforms.optics.value=fog.density
    this.cull?.(camera)
    this.borough?.prepare(camera,this.high)
  }
  private mesh?:ReturnType<typeof skylineMesh>
  private key=''
  private mode=''
  constructor(private scene:Scene,private frame:LocalFrame,private survey?:BuildingAtlas,private sun?:Vector3) {}

  private async skyline(key:string,abort:AbortSignal) {
    if(key==='tokyo' && this.mesh){
      const mod=await import('./stationHorizon')
      if(abort.aborted||!this.mesh)return
      const towers=await mod.stationHorizon(this.mesh.material.uniforms,abort)
      if(!towers)return
      if(abort.aborted||!this.mesh){towers.dispose();return}
      this.mesh.add(towers.mesh)
      this.borough=towers
      return
    }
    if(!this.survey||(key!=='new-york'&&key!=='brooklyn'&&key!=='san-francisco'))return
    const site=DEPARTURES.find(d=>d.id===key)
    const [mod,packets]=await Promise.all([
      import('./borough'),this.survey.district(key==='brooklyn'?'downtown':key==='san-francisco'?'bay':'midtown'),
    ])
    if(abort.aborted||!packets||!site||!this.mesh)return
    const frame=new LocalFrame(site.lon,site.lat)
    const towers=await mod.buildBorough(frame,packets,this.mesh.material.uniforms,abort,key==='san-francisco')
    if(!towers)return
    if(abort.aborted||!this.mesh){towers.dispose();return}
    this.mesh.add(towers.mesh)
    this.borough=towers
  }

  rebase() {
    const site=DEPARTURES.find(d=>d.id===this.key)
    if (!this.mesh||!site) return
    const anchor=this.frame.toLocal(site.lon,site.lat)
    const k=this.frame.tileSize(0)/(WORLD_SIZE*Math.cos(site.lat*Math.PI/180))
    this.mesh.position.set(anchor.x,0,anchor.z)
    this.mesh.scale.set(k,1,k)
  }

  update(key:string,x:number,z:number,preset:LightingPreset,weather:WeatherKind,high=true) {
    this.high=high
    if (this.key!==key) {
      this.dispose()
      this.key=key
      this.mesh=skylineMesh(key)
      if (this.mesh) {
        this.cull=skylineView(this.mesh,key==='fuji',()=>this.borough)
        if(this.survey&&(key==='tokyo'||key==='new-york'||key==='brooklyn'||key==='san-francisco')){
          this.building=new AbortController()
          void this.skyline(key,this.building.signal).catch(()=>{ /* The OSM silhouette remains. */ })
        }
        this.scene.add(this.mesh)
        this.rebase()
      }
    }
    if (!this.mesh) return
    this.mesh.visible=weather!=='fog' && Math.hypot(this.mesh.position.x-x,this.mesh.position.z-z)<(key==='san-francisco'?9600:3550)
    if(this.sun)this.mesh.material.uniforms.sunlight.value.copy(this.sun)
    if (this.mode===preset+weather) return
    this.mode=preset+weather
    const u=this.mesh.material.uniforms
    u.horizon.value.setHex(composeAtmosphere(preset,weather).background)
    if(!this.sun)u.sunlight.value.fromArray(atmospheres[preset].sunPosition).normalize()
    u.dusk.value=Number(preset==='dusk')
    u.night.value=Number(preset==='night')
    u.storm.value=weather==='fog'?1:weather==='rain'?.64:0
  }

  dispose() {
    this.building?.abort()
    this.building=undefined
    this.borough?.dispose()
    this.borough=undefined
    if (this.mesh) {
      this.mesh.removeFromParent()
      this.mesh.dispose()
      this.mesh.geometry.dispose()
      this.mesh.material.dispose()
      this.mesh=undefined
      this.cull=undefined
    }
    this.key=this.mode=''
  }
}

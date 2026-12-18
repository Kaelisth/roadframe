import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Frustum, InterleavedBuffer, InterleavedBufferAttribute,
  Matrix4, Mesh, ShaderMaterial, type Camera, type IUniform,
} from 'three'
import { stationProjection, valleyAir } from './aerial'
import { bayline } from './bayline'
import { LocalFrame } from '../core/geo'
import type { BuildingAtlas } from '../map/manhattan'
import { volumes, type Building } from '../workers/manhattan'

export interface Block {
  start:number;end:number
  x:number;z:number;y:number
  dx:number;dz:number;radius:number;trees?:boolean
}
type Survey=NonNullable<Awaited<ReturnType<BuildingAtlas['district']>>>

/** Keep measured setbacks and open courtyards at telephoto distances using
 * the same download as the near envelope. Reuse positions on adjoining
 * panels and derive normals from the face in the fragment shader. */
class Outline {
  private seen=new Set<number>()
  private vertices=new Int16Array(6*8192)
  private indices=new Uint32Array(32768)
  private n=0
  private cursor=0
  private parcels:Block[]=[]

  add(house:Building,t:{x:number;z:number;scale:number}){
    const {vertices:v,sides,roof,bin,year,top}=house
    // A large roof may occur in up to four neighbouring clipped tiles.
    // Each record still contains the full original (unclipped) volume.
    if(this.seen.has(bin))return
    this.seen.add(bin)

    const style=house.modelled?4:!year?0:year<1918?1:year<1952?2:3
    const phase=(Math.imul(bin,0x7feb352d)>>>15)&4095
    let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
    const start=this.cursor,base=this.n
    const maximum=v.length+sides.length
    if((base+maximum)*6>this.vertices.length){
      const bigger=new Int16Array(2*Math.max((base+maximum)*6,this.vertices.length))
      bigger.set(this.vertices)
      this.vertices=bigger
    }
    const end=start+sides.length*3+roof.length
    if(end>this.indices.length){
      const bigger=new Uint32Array(2*Math.max(end,this.indices.length))
      bigger.set(this.indices)
      this.indices=bigger
    }
    const attributes=this.vertices
    const height=Math.round(top*8)
    const point=(u:number,y:number,w:number)=>{
      const a=Math.round((t.x+u*t.scale)*8),b=Math.round((t.z+w*t.scale)*8)
      const j=this.n++*6
      attributes[j]=a
      attributes[j+1]=Math.round(y*8)
      attributes[j+2]=b
      attributes[j+3]=height
      attributes[j+4]=style
      attributes[j+5]=phase
      x=Math.min(x,a);z=Math.min(z,b);X=Math.max(X,a);Z=Math.max(Z,b)
    }
    for(const p of v)point(p.x,p.y,p.z)
    const tri=this.indices
    for(let j=0;j<sides.length;j+=2){
      const a=sides[j],b=sides[j+1],lo=v[a],hi=v[b]
      if(hi.y-lo.y<.57||Math.abs(hi.x-lo.x)+Math.abs(hi.z-lo.z)<.31)continue
      // NYC1 stores a vertical rectangle as the two opposite corners.
      const k=this.n
      point(lo.x,hi.y,lo.z);point(hi.x,lo.y,hi.z)
      tri[this.cursor++]=base+a;tri[this.cursor++]=k;tri[this.cursor++]=base+b
      tri[this.cursor++]=base+a;tri[this.cursor++]=base+b;tri[this.cursor++]=k+1
    }
    for(let j=0;j<roof.length;j++)tri[this.cursor++]=base+roof[j]
    const dx=(X-x)/16,dz=(Z-z)/16,y=top/2
    this.parcels.push({start,end:this.cursor,x:(x+X)/16,z:(z+Z)/16,y,dx,dz,radius:Math.hypot(dx,dz,y)+2})
  }

  finish(uniforms:Record<string,IUniform>,bay=false){
    if(!this.cursor)throw Error('Empty skyline')
    return skylineBatch(this.vertices.slice(0,this.n*6),this.indices.slice(0,this.cursor),this.parcels,
      uniforms,bay?'San Francisco':'Manhattan')
  }
}

export function skylineBatch(vertices:Int16Array,indices:Uint32Array,parcels:Block[],
    uniforms:Record<string,IUniform>,name:'Shibuya'|'San Francisco'|'Manhattan'){
  const geometry=new BufferGeometry()
  const packed=new InterleavedBuffer(vertices,6)
  geometry.setAttribute('position',new InterleavedBufferAttribute(packed,3,0))
  geometry.setAttribute('parcel',new InterleavedBufferAttribute(packed,3,3))
  geometry.setIndex(new BufferAttribute(indices.slice(),1).setUsage(DynamicDrawUsage))
  const defines=name==='San Francisco'?{INLET:1}:name==='Shibuya'?{VALLEY:1}:{}
  const material=new ShaderMaterial({uniforms,vertexShader,fragmentShader,defines})
  const mesh=new Mesh(geometry,material)
  mesh.name=name+' · surveyed skyline'
  mesh.frustumCulled=false
  mesh.renderOrder=4
  mesh.layers.enable(1)
  return new Borough(mesh,parcels,indices,name==='Shibuya')
}

export async function buildBorough(frame:LocalFrame,packets:Survey,uniforms:Record<string,IUniform>,abort:AbortSignal,bay=false){
  const model=new Outline()
  // Most of Brooklyn's brick waterfront is well below the skyscrapers
  // of Manhattan. Keep the former factory roofs above the tree line.
  const roofLimit=(bin:number)=>bin>=3000000?26:52
  let start=performance.now()
  for(const [key,packet] of packets){
    const id={x:key%32768,y:key>>15,z:15}
    const t=frame.tileTransform(id)
    const span=frame.tileGroundSize(id),data=packet.slice().buffer
    for(const house of bay?bayline(data,span):volumes(data,span,roofLimit)){
      if(abort.aborted)return
      model.add(house,t)
      // Keep camera input responsive while assembling the distant layer.
      if(performance.now()-start>3){
        await new Promise<void>(resume=>setTimeout(resume,0))
        start=performance.now()
      }
    }
  }
  if(!abort.aborted)return model.finish(uniforms,bay)
}

class Borough {
  private readonly matrix=new Matrix4()
  private readonly frustum=new Frustum()
  private readonly mask:Uint8Array
  constructor(readonly mesh:Mesh<BufferGeometry,ShaderMaterial>,private blocks:Block[],private source:Uint32Array,private valley=false){
    this.mask=new Uint8Array(blocks.length).fill(1)
  }

  /** Suppress older OSM oriented boxes, including separate antenna/roof
   * parts whose centroids lie inside the measured silhouette. */
  covers(x:number,z:number,height:number){
    if(this.valley)return x*x+z*z<1790**2
    for(const p of this.blocks)if(Math.abs(x-p.x)<p.dx+1&&Math.abs(z-p.z)<p.dz+1&&height<p.y*2.36+12)return true
    return false
  }

  prepare(camera:Camera,high=true){
    const world=this.mesh.matrixWorld
    const k=Math.hypot(world.elements[0],world.elements[2])
    const x=(camera.matrixWorld.elements[12]-world.elements[12])/k
    const z=(camera.matrixWorld.elements[14]-world.elements[14])/k
    const near=(404/k)**2
    const street=this.valley&&camera.matrixWorld.elements[13]<37
    this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(world)
    this.frustum.setFromProjectionMatrix(this.matrix)
    let changed=false
    for(let i=0;i<this.blocks.length;i++){
      const b=this.blocks[i]
      const d2=(x-b.x)**2+(z-b.z)**2
      let active=d2>=near && (!b.trees || d2>=451**2 && d2<(high?3140:2070)**2)?1:0
      if(street && active){
        // Far sheds fall behind the nearest city blocks at driver height.
        // Keep the complete terrain-facing silhouettes in aerial photos.
        const range=b.trees?(high?1350:879):(high?497:332)+Math.max(0,b.y)*35
        if(d2>range*range)active=0
      }
      if(active)for(let j=0;j<4;j++){
        const p=this.frustum.planes[j],n=p.normal
        if(n.x*b.x+n.y*b.y+n.z*b.z+p.constant< -b.radius){active=0;break}
      }
      if(this.mask[i]!==active){this.mask[i]=active;changed=true}
    }
    if(!changed)return
    const g=this.mesh.geometry,index=g.getIndex()!
    let write=0
    for(let i=0;i<this.blocks.length;i++)if(this.mask[i]){
      const {start,end}=this.blocks[i]
      index.array.set(this.source.subarray(start,end),write)
      write+=end-start
    }
    g.setDrawRange(0,write)
    index.clearUpdateRanges()
    if(write){index.addUpdateRange(0,write);index.needsUpdate=true}
  }

  dispose(){
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

const vertexShader=/*glsl*/`
  attribute vec3 parcel;
  varying vec3 coord,eye;
  flat varying vec3 profile;
  void main(){
    coord=position*.125;
    eye=cameraPosition-(modelMatrix*vec4(coord,1.)).xyz;
    profile=parcel*vec3(.125,1.,1./4096.);
    vec3 footing=coord;
    #ifndef VALLEY
      if(footing.y<.1)footing.y-=6.1;
    #endif
    vec3 v=(modelViewMatrix*vec4(footing,1.)).xyz;
    #ifdef VALLEY
      ${stationProjection}
    #else
      float d=length(v), r=max(0.,d-560.);
      v*=min(1.,(560.+1000.*r/(r+1200.))/max(.01,d));
    #endif
    gl_Position=projectionMatrix*vec4(v,1.);
  }`

const fragmentShader=/*glsl*/`
  varying vec3 coord,eye;
  flat varying vec3 profile;
  uniform vec3 horizon,sunlight;
  uniform float night,dusk,storm,optics;
  float hash(vec2 point){
    vec3 h=fract(point.xyx*vec3(.1342,.1411,.1024));
    h+=dot(h,h.yzx+19.19);
    return fract((h.x+h.y)*h.z);
  }
  void main(){
    vec3 wall=normalize(cross(dFdx(coord),dFdy(coord)));
    vec3 view=normalize(eye);
    float seed=profile.z;
    float level=clamp(coord.y/profile.x,0.,1.);
    float d=length(eye.xz);
    #ifdef VALLEY
      ${valleyAir('d','optics')}
      if(profile.y==5.){
        float rim=smoothstep(-.26,1.,wall.y);
        vec3 needles=mix(vec3(.021,.042,.041),vec3(.058,.129,.045),seed);
        float rough=hash(floor(coord.xz*.29)+seed);
        float sun=max(0.,dot(wall,sunlight));
        vec3 tone=.44*vec3(.54,.78,.96)+.32*rim+sun*mix(vec3(.91,.89,.61),vec3(1.69,.74,.28),dusk);
        vec3 colour=needles*tone*(.84+rough*.46);
        colour=mix(colour,needles*vec3(.048,.092,.13),night);
        float fade=rfAir*(1.-smoothstep(2110.,2580.,d));
        gl_FragColor=vec4(mix(horizon,colour,fade),1.);
        return;
      }
    #endif
    bool deco=profile.y==2., brick=profile.y==1.;
    bool glazed=profile.y>=3.||(profile.y==0.&&seed<.6);
    float course=abs(wall.z)>abs(wall.x)?coord.x:coord.z;
    vec2 st=vec2(course*(glazed?.44:.38),coord.y/(glazed?3.84:3.33));
    vec2 aa=min(vec2(1.),fwidth(st));
    vec2 edge=.5-abs(fract(st)-.5);
    vec2 frame=smoothstep(vec2(0.),(glazed?vec2(.072,.22):vec2(.28,.32))+aa*.24,edge);
    float area=mix(frame.x*frame.y,glazed?.62:.38,smoothstep(.32,1.,max(aa.x,aa.y)));
    float room=hash(floor(st)+seed*147.);
    float suite=hash(floor(st*vec2(.215,1.))+seed*412.);
    float key=max(0.,dot(wall,sunlight));
    vec3 base=brick?vec3(.31,.184,.142):deco?vec3(.501,.434,.349):mix(vec3(.132,.195,.244),vec3(.235,.264,.296),seed);
    vec3 sun=mix(vec3(.87,.84,.79),vec3(1.49,.71,.35),dusk);
    vec3 color=base*(vec3(.37,.49,.64)+sun*key);
    if(glazed){
      vec3 refl=reflect(-view,wall);
      float gleam=pow(max(0.,dot(refl,sunlight)),28.);
      float sheen=smoothstep(-.24,.62,refl.y);
      vec3 mirror=mix(vec3(.118,.142,.184),horizon*(.66+key*.18),sheen)+sun*gleam*.85;
      color=mix(color,mirror,.67*area+.22);
    }
    color*=.73+.36*level;
    color=mix(color,base*vec3(.05,.093,.178),night);
    if(abs(wall.y)<.52){
      color*=1.-area*(glazed?.11:.48);
      float lit=smoothstep(.56,.84,suite*.6+room*.4);
      vec3 radiance=mix(vec3(.89,.485,.218),vec3(.29,.61,.97),seed);
      color+=radiance*area*lit*(1.13*night+.31*dusk);
      if(profile.y==4.&&level>.79){
        color+=vec3(.318,.642,.98)*(.46+dusk*.6+night)*
          (smoothstep(.80,.84,level)*.59+.79*step(.991,level));
      }
    }
    #ifdef INLET
      float blend=exp(-.000216*d)*(.797+.147*level)*(1.-storm);
    #else
      float blend=exp(-.00065*d)*(.762+.094*level)*(1.-storm);
    #endif
    #ifdef VALLEY
      blend=rfAir*(.94+.06*level)*(1.-.85*smoothstep(2120.,2730.,d));
    #else
      blend*=.78+.22*smoothstep(.0,.3,level);
    #endif
    gl_FragColor=vec4(mix(horizon,color,blend),1.);
  }`

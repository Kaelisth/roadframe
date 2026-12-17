import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, type Scene,
} from 'three'
import { elevated,moveAxis,type Crossing } from '../map/eastRiver'
import type { Grade } from '../map/grade'

const capacity=470, lifetime=14
interface Track {
  x:number;z:number;deck:number;heading:number;crossing?:Crossing
}
interface Patch extends Track { distance:number;opacity:number;stamp:number }

function tread() {
  const geometry=new BufferGeometry()
  const index=[]
  for(let i=0;i<capacity*2;i++){
    const n=4*i
    index.push(n,n+1,n+2,n+2,n+1,n+3)
  }
  geometry.setIndex(index)
  geometry.setDrawRange(0,0)
  geometry.setAttribute('position',new BufferAttribute(new Float32Array(capacity*24),3).setUsage(DynamicDrawUsage))
  geometry.setAttribute('mark',new BufferAttribute(new Float32Array(capacity*32),4).setUsage(DynamicDrawUsage))
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true,
    uniforms:{elapsed:{value:0}},
    vertexShader:/*glsl*/`
      attribute vec4 mark;
      varying vec3 uvw;
      uniform float elapsed;
      void main() {
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        float wear=1.-smoothstep(5.,14.,elapsed-mark.z);
        uvw=vec3(mark.xy,wear*mark.w*(1.-smoothstep(64.,126.,length(eye.xyz))));
      }`,
    fragmentShader:/*glsl*/`
      varying vec3 uvw;
      void main(){
        float shoulder=1.-smoothstep(.65,1.,abs(uvw.x));
        float siping=1.-.24*smoothstep(.24,.48,abs(fract(uvw.x*2.55)-.5));
        float grain=.90+.10*fract(37.121*fract(dot(floor(uvw.xy*vec2(18.,30.)),vec2(.71,.231))));
        gl_FragColor=vec4(.005,.006,.009,shoulder*siping*grain*uvw.z);
      }`,
  })
  const mesh=new Mesh(geometry,material)
  mesh.visible=false
  mesh.name='Rear tyres · skid marks'
  mesh.frustumCulled=false
  return mesh
}

/** Two independent contact ribbons. Each segment is fully owned by one
 * slot, so wrapping the fixed buffer can never connect unrelated slides. */
export class TireMarks {
  private mesh?:ReturnType<typeof tread>
  private prev?:Patch
  private time=0
  private last=-Infinity
  private count=0
  constructor(private scene:Scene){}
  update(dt:number,p:Track,gripLoss:number,wet:boolean,grade?:Grade) {
    if(!(dt>0))return
    this.time+=Math.min(dt,.05)
    if(this.mesh) {
      this.mesh.material.uniforms.elapsed.value=this.time
      if(this.time-this.last>lifetime)this.dispose()
    }
    const a=this.prev
    const length=a?Math.hypot(p.x-a.x,p.z-a.z):0
    if(gripLoss<=.01 || length>3) {this.prev=undefined;return}
    if(a && length<.135)return
    const b:Patch={...p,distance:(a?.distance??0)+length,stamp:this.time,opacity:Math.min(1,gripLoss)*(wet?.27:.68)}
    this.prev=b
    if(!a)return
    if(!this.mesh){
      this.mesh=tread()
      this.scene.add(this.mesh)
    }
    const {geometry,material}=this.mesh
    const pos=geometry.getAttribute('position') as BufferAttribute
    const attr=geometry.getAttribute('mark') as BufferAttribute
    const k=(this.count%capacity)*8
    for(let i=0;i<2;i++) {
      const q=i===0?a:b
      const s=Math.sin(q.heading),c=Math.cos(q.heading)
      for(let wheel=0;wheel<2;wheel++) {
        for(let edge=0;edge<2;edge++) {
          const side=(wheel-.5)*1.754+(edge-.5)*.296
          const x=q.x+c*side-s*1.335,z=q.z+s*side+c*1.335
          const j=k+wheel*4+i*2+edge
          pos.setXYZ(j,x,q.deck+.019+(grade?.elevation(x,z)??0)+elevated(q.crossing,x,z),z)
          attr.setXYZW(j,edge?1:-1,q.distance,q.stamp,q.opacity)
        }
      }
    }
    this.last=this.time
    material.uniforms.elapsed.value=this.time
    for(const data of [pos,attr]) {
      // Several no-display simulation steps may be batched together.
      if(data.updateRanges.length<24)data.addUpdateRange(k*data.itemSize,8*data.itemSize)
      else {data.clearUpdateRanges();data.addUpdateRange(0,data.array.length)}
      data.needsUpdate=true
    }
    this.mesh.visible=true
    geometry.setDrawRange(0,Math.min(++this.count,capacity)*12)
  }
  shift(dx:number,dz:number) {
    if(this.prev){
      this.prev.x+=dx;this.prev.z+=dz
      if(this.prev.crossing)this.prev.crossing=moveAxis(this.prev.crossing,dx,dz)
    }
    if(!this.mesh)return
    const pos=this.mesh.geometry.getAttribute('position') as BufferAttribute
    for(let i=0;i<Math.min(this.count,capacity)*8;i++){
      pos.setX(i,pos.getX(i)+dx)
      pos.setZ(i,pos.getZ(i)+dz)
    }
    pos.clearUpdateRanges()
    pos.addUpdateRange(0,pos.array.length)
    pos.needsUpdate=true
  }
  dispose() {
    this.prev=undefined
    if(!this.mesh)return
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh=undefined
    this.count=this.time=0
    this.last=-Infinity
  }
}

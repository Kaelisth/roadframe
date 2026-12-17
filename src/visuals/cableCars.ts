import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, PlaneGeometry, ShaderMaterial, type Group,
} from 'three'
import { Grade } from '../map/grade'
import { LocalFrame } from '../core/geo'
import { cablePose, services } from '../map/cableTimetable'
import { californiaCar,cableMaterial } from './californiaCar'

const anchor=()=>Grade.at(new LocalFrame(-122.4014,37.7913))!

/** The trucks straddle the rails on a longer wheelbase than a passenger
 * car. Solve both contact points in the same terrain chart as the tracks. */
export function cableTransform(out:Object3D,grade:Grade,pose:ReturnType<typeof cablePose>){
  const {x,z,heading}=pose
  const dx=Math.sin(heading),dz=-Math.cos(heading)
  const a=grade.elevation(x+2.677*dx,z+2.677*dz),b=grade.elevation(x-2.677*dx,z-2.677*dz)
  const pitch=Math.atan((a-b)/5.354)
  const roll=Math.atan(grade.rise(x,z,-dz,dx,.544)*Math.cos(pitch))
  out.position.set(x,.377+.5*(a+b),z)
  out.rotation.set(pitch,-heading,roll,'YXZ')
  out.updateMatrix()
}

export class CableCars {
  private readonly paint=cableMaterial()
  private readonly car=californiaCar()
  private readonly batch=new InstancedMesh(this.car,this.paint.body,services.length)
  private readonly contact=new InstancedMesh(new PlaneGeometry(3.86,11.15).rotateX(-Math.PI/2).translate(0,.044,0),
    new ShaderMaterial({
      transparent:true,depthWrite:false,
      vertexShader:`varying vec2 vDeck;attribute float clearance;varying float vFade;
        void main(){
          vDeck=position.xz;vFade=clearance;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader:`varying vec2 vDeck; varying float vFade;
        void main(){
          vec2 d=max(vec2(0.),abs(vDeck)-vec2(.67,3.62));
          float dark=exp(-dot(d,d)*2.89);
          float wheel=length(abs(vDeck)-vec2(.55,2.68));
          gl_FragColor=vec4(.009,.008,.012,vFade*(dark*.58+.17*exp(-wheel*wheel)));
        }`,
    }),services.length)
  private readonly fade=new InstancedBufferAttribute(new Float32Array(services.length),1)
  private readonly pose=new Object3D()
  private readonly grade=anchor()
  private time=0
  constructor(root:Group){
    this.batch.name='California Street · double-ended grip cars'
    this.car.setAttribute('clearance',this.fade.setUsage(DynamicDrawUsage))
    this.batch.layers.enable(1)
    this.batch.instanceMatrix.setUsage(DynamicDrawUsage)
    this.batch.count=0
    this.contact.name='Cable · contact patches'
    this.contact.geometry.setAttribute('clearance',this.fade)
    this.contact.instanceMatrix=this.batch.instanceMatrix
    this.contact.count=0
    root.add(this.batch,this.contact)
  }
  update(dt:number,night:number,high:boolean,x:number,z:number){
    this.time+=dt
    this.paint.light.value=night
    let count=0
    for(const start of services){
      const p=cablePose(start+this.time)
      const a=x-p.x,b=z-p.z
      const d=Math.hypot(a,b),r=high?366:204
      if(d>=r)continue
      const dx=Math.sin(p.heading),dz=-Math.cos(p.heading)
      const lateral=Math.abs(a*dz-b*dx),along=Math.abs(a*dx+b*dz)
      const clear=Math.min(1,Math.max((lateral-1.63)/.76,(along-6.6)/1.75),(r-d)/42,
        (p.x+1750)/18,(416-p.x)/18)
      if(clear<=0)continue
      cableTransform(this.pose,this.grade,p)
      this.batch.setMatrixAt(count,this.pose.matrix)
      this.fade.setX(count++,clear)
    }
    this.contact.visible=this.batch.visible=count>0
    this.contact.count=this.batch.count=count
    if(!count)return
    this.batch.instanceMatrix.needsUpdate=true
    this.fade.needsUpdate=true
    this.batch.computeBoundingSphere()
    this.contact.boundingSphere=this.batch.boundingSphere
  }
  dispose(){
    this.contact.removeFromParent()
    this.contact.dispose()
    this.contact.geometry.dispose()
    this.contact.material.dispose()
    this.batch.removeFromParent()
    this.batch.dispose()
    this.car.dispose()
    this.paint.map.dispose()
    this.paint.body.dispose()
  }
}

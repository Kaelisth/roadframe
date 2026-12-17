import {
  type Camera, Color, Frustum, Matrix4, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, type Scene, Sphere, Vector3,
} from 'three'
import type { Square } from '../map/square'
import { planCrowd, stepPedestrian, type WalkPose } from '../map/footsteps'
import type { Traffic } from '../vehicle/traffic'
import type { Sightline } from './sightline'
import { pedestrians } from './pedestrians'

const jackets=[0xf3ce76,0x51909a,0xbd4139,0xe9e4d4,0x526179,0x27716c,0x866b7c,0x233054,
  0xf39576,0x6897cc,0xebcbcc,0x24242d,0x979495,0xd59439,0x3d5972,0x454938]
interface Vehicle {x:number;z:number;c:number;s:number}
const smooth=(u:number)=>u<=0?0:u>=1?1:u*u*(3-2*u)

/** Widen the flow before people reach a stopped car. Choose a side from
 * the original lane, so an individual does not flip around at its bumper. */
function divert(p:WalkPose,tx:number,tz:number,v:Vehicle,r:number) {
  const dx=p.x-v.x,dz=p.z-v.z
  const dist=dx*tx+dz*tz
  if(Math.abs(dist)>8) return
  const side=dx*tz-dz*tx
  const forward=Math.abs(tx*v.s-tz*v.c), across=Math.abs(tx*v.c+tz*v.s)
  const width=2.32*across+.99*forward+r, length=2.32*forward+.99*across+r
  if(Math.abs(side)>width+1.4) return
  const avoidance=(width+1.28-Math.abs(side))*.71
  const push=(side>=0?1:-1)*Math.max(0,avoidance)*smooth((length+3.5-Math.abs(dist))/3.5)
  p.x+=tz*push
  p.z-=tx*push
}

function clearCar(p:WalkPose,v:Vehicle,r:number) {
  const x=p.x-v.x,z=p.z-v.z
  const side=x*v.c+z*v.s,front=x*v.s-z*v.c
  const across=1.02+r-Math.abs(side),along=2.35+r-Math.abs(front)
  if(across<=0 || along<=0) return
  if(across<along) {
    const d=side>=0?across:-across
    p.x+=v.c*d; p.z+=v.s*d
  } else {
    const d=front>=0?along:-along
    p.x+=v.s*d; p.z-=v.c*d
  }
}

/** Two-way crowd on all five pedestrian crossings. One articulated draw,
 * also reflected in wet asphalt. No animation clock runs behind a modal. */
export class Commuters {
  private readonly model=pedestrians(true)
  private readonly paths=planCrowd()
  private readonly poses=this.paths.map(()=>({x:0,z:0,yaw:0,height:0,metres:0,gait:0}))
  private readonly pose=new Object3D()
  private readonly people=this.paths.length
  private readonly frame=new InstancedBufferAttribute(new Float32Array(this.people*4),4).setUsage(DynamicDrawUsage)
  readonly mesh=new InstancedMesh(this.model.geometry,this.model.material,this.people)
  private readonly frustum=new Frustum()
  private readonly projection=new Matrix4()
  private readonly bounds=new Sphere(new Vector3(),1.83)
  private readonly palette=jackets.map(n=>new Color(n))
  private readonly vehicles:Vehicle[]=[]
  private count=0
  private x=0
  private z=0
  private k=1

  constructor(scene:Scene,sightline?:Sightline) {
    const {model,mesh}=this
    if (sightline) {
      const base=model.material.onBeforeCompile.bind(model.material)
      model.material.customProgramCacheKey=()=>'commuters-sight'
      model.material.onBeforeCompile=(s,r)=>{base(s,r);sightline.apply(s)}
    }
    mesh.name='Shibuya · scramble pedestrians'
    mesh.layers.enable(1)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.geometry.setAttribute('walkFrame',this.frame)
    mesh.boundingSphere=new Sphere(new Vector3(6,1.4,0),51)
    mesh.setColorAt(0,this.palette[0])
    scene.add(mesh)
  }

  private obstacle=(x:number,z:number,heading:number,alpha=1)=>{
    x=(x-this.x)/this.k; z=(z-this.z)/this.k
    if (alpha<.1 || Math.abs(x-6)>40 || Math.abs(z)>31) return
    const v=this.vehicles[this.count]??={x:0,z:0,c:0,s:0}
    v.x=x;v.z=z;v.c=Math.cos(heading);v.s=Math.sin(heading)
    this.count++
  }
  update(square:Square,car:{x:number;z:number},heading:number,rain:boolean,traffic?:Pick<Traffic,'visitDrivers'>) {
    this.model.setRain(rain)
    this.model.time.value=square.time
    this.count=0
    this.x=square.x; this.z=square.z; this.k=square.scale
    this.mesh.position.set(this.x,0,this.z)
    this.mesh.scale.set(this.k,1,this.k)
    this.obstacle(car.x,car.z,heading)
    traffic?.visitDrivers(this.obstacle)
    const r=rain?.67:.43, poses=this.poses
    for(let i=0;i<this.people;i++) {
      const lane=this.paths[i], p=stepPedestrian(lane,square.time,poses[i])
      for(let j=0;j<this.count;j++) divert(p,lane.tx,lane.tz,this.vehicles[j],r)
    }
    // Relax only when a vehicle perturbs a crossing, or canopies need room.
    const space=rain?1.16:.74
    if(this.count || rain) for(let iter=0;iter<5;iter++) {
      for(let i=0;i<this.people;i++) {
        const a=poses[i]
        for(let j=i+1;j<this.people;j++) {
          const b=poses[j],dx=a.x-b.x,dz=a.z-b.z
          const d2=dx*dx+dz*dz
          if(d2>=space*space || d2<.000001) continue
          const f=(space/Math.sqrt(d2)-1)*.5
          a.x+=dx*f; a.z+=dz*f; b.x-=dx*f; b.z-=dz*f
        }
      }
      for(const p of poses) for(let j=0;j<this.count;j++) clearCar(p,this.vehicles[j],r)
    }
  }

  /** Mirrors and the driving lens see different subsets. Update only the
   * leading range before each pass, including the matching accessory seed. */
  prepareView(camera:Camera) {
    const poses=this.poses, o=this.pose
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    let n=0
    for(let i=0;i<this.people;i++) {
      const p=poses[i]
      this.bounds.center.set(this.x+p.x*this.k,p.height+1,this.z+p.z*this.k)
      if(!this.frustum.intersectsSphere(this.bounds)) continue
      this.frame.setXYZW(n,p.metres,p.gait,this.paths[i].seed,i)
      this.mesh.setColorAt(n,this.palette[(i*7)%jackets.length])
      o.position.set(p.x,p.height,p.z)
      o.rotation.y=p.yaw
      o.updateMatrix()
      this.mesh.setMatrixAt(n++,o.matrix)
    }
    this.mesh.count=n
    this.mesh.instanceColor!.needsUpdate=true
    this.mesh.instanceMatrix.needsUpdate=true
    this.frame.needsUpdate=true
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.model.geometry.dispose()
    this.model.material.dispose()
  }
}

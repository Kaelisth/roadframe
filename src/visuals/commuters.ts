import type { Camera, Scene } from 'three'
import { WalkerBatch } from './walkerBatch'
import type { Square } from '../map/square'
import { planCrowd, stepPedestrian, type WalkPose } from '../map/footsteps'
import type { Traffic } from '../vehicle/traffic'
import type { Sightline } from './sightline'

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
  private readonly paths=planCrowd()
  private readonly poses=this.paths.map(()=>({x:0,z:0,yaw:0,height:0,metres:0,gait:0}))
  private readonly people=this.paths.length
  private readonly batch:WalkerBatch
  get mesh(){return this.batch.mesh}
  private readonly vehicles:Vehicle[]=[]
  private count=0
  private x=0
  private z=0
  private k=1

  constructor(scene:Scene,sightline?:Sightline) {
    this.batch=new WalkerBatch(this.poses,this.paths,sightline)
    this.mesh.name='Shibuya · scramble pedestrians'
    scene.add(this.mesh)
  }

  private obstacle=(x:number,z:number,heading:number,alpha=1)=>{
    x=(x-this.x)/this.k; z=(z-this.z)/this.k
    if (alpha<.1 || Math.abs(x-6)>40 || Math.abs(z)>31) return
    const v=this.vehicles[this.count]??={x:0,z:0,c:0,s:0}
    v.x=x;v.z=z;v.c=Math.cos(heading);v.s=Math.sin(heading)
    this.count++
  }
  update(square:Square,car:{x:number;z:number},heading:number,rain:boolean,traffic?:Pick<Traffic,'visitDrivers'>) {
    this.batch.model.setRain(rain)
    this.batch.model.time.value=square.time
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

  castShadows(field:import('./travellingShade').TravellingShade){this.batch.castShadows(field)}
  prepareView(camera:Camera) { this.batch.prepareView(camera) }
  dispose() { this.batch.dispose() }
}

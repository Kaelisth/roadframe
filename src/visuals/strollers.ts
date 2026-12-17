import type { Camera, Group } from 'three'
import type { WalkPose } from '../map/footsteps'
import { WalkerBatch } from './walkerBatch'

interface Track {
  x:number;z:number
  c:number;s:number
  run:number;r:number
  speed:number;lap:number;offset:number
  seed:number;height:number
}

/** Arc-length parameterised stadium loop. The two-way walk never has to
 * turn in place or snap to a hidden origin at the edge of a plaza. */
export function circulate(track:Track,time:number,p:WalkPose) {
  const {run,r,lap,offset,speed,c,s}=track
  const d=offset+time*speed,t=d%lap,half=lap/2
  const k=t>=half?-1:1
  const along=t%half
  const a=Math.max(0,(along-run)/r)
  const lateral=k*r*Math.cos(a)
  const forward=k*(along<=run?along-run/2:run/2+r*Math.sin(a))
  p.x=track.x+c*lateral+s*forward
  p.z=track.z-s*lateral+c*forward
  p.height=track.height
  p.yaw=Math.atan2(s,c)+(k<0?Math.PI:0)-a
  p.metres=d
  p.gait=.98
}

export class Strollers {
  readonly tracks:Track[]=[]
  readonly poses:WalkPose[]=[]
  private batch?:WalkerBatch
  private distant?:WalkerBatch
  private time=0
  constructor(private parent:Group) {}
  walk(x:number,z:number,y:number,yaw:number,run:number,r:number,count:number,speed=1.23) {
    const lap=run*2+2*Math.PI*r
    const j=this.tracks.length
    for(let i=0;i<count;i++) {
      const seed=((i+j+1)*.75487767)%1
      const offset=(i+.13+.366*seed)*lap/count
      this.tracks.push({x,z,height:y,c:Math.cos(yaw),s:Math.sin(yaw),run,r,lap,speed,offset,seed})
      this.poses.push({x,z,height:y,metres:0,yaw,gait:1})
    }
  }
  update(dt:number,rain:boolean,high:boolean) {
    this.time+=dt
    if(!high) {
      this.dispose()
      return
    }
    if (!this.batch) {
      this.batch=new WalkerBatch(this.poses,this.tracks)
      this.batch.mesh.name='Plaza promenades'
      this.distant=new WalkerBatch(this.poses,this.tracks,undefined,true)
      this.distant.mesh.name='Plaza promenades · distance'
      this.parent.add(this.batch.mesh,this.distant.mesh)
    }
    for(let i=0;i<this.poses.length;i++)circulate(this.tracks[i],this.time,this.poses[i])
    this.batch.model.time.value=this.time
    this.batch.model.setRain(rain)
    if(this.distant){
      this.distant.model.time.value=this.time
      this.distant.model.setRain(rain)
    }
  }
  castShadows(field:import('./travellingShade').TravellingShade){this.batch?.castShadows(field,this.parent)}
  prepareView(camera:Camera){
    this.batch?.prepareView(camera,36)
    this.distant?.prepareView(camera,165,36)
  }
  dispose(){
    this.batch?.dispose();this.batch=undefined
    this.distant?.dispose();this.distant=undefined
  }
}

import { garage } from '../vehicle/garage'
import type { AnalogDrive } from '../vehicle/gamepad'
import { pointAt } from './itinerary'
import type { Route } from './roadGraph'
import { locate,type Driver } from './session'

const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(v,hi))
const step=1.5
function tangent(route:Route,at:number,half:number){
  const a=pointAt(route,at-half),b=pointAt(route,at+half)
  return Math.atan2(b.x-a.x,a.z-b.z)
}
function angle(x:number){return Math.atan2(Math.sin(x),Math.cos(x))}

export function aligned(route:Route,driver:Driver) {
  return route.length>24 && Math.abs(driver.speed)<1.22 && Math.abs(angle(tangent(route,0,7)-driver.heading))<.76
}

/** Preview curvature in route metres, then propagate braking constraints
 * backwards. The car can only be driven via its public analog controls.
 * Neither the sampled path nor this driver owns a vehicle transform. */
export class Cruise {
  private speeds:Float32Array
  private s=0
  private behind=0
  private stalled=0
  private input:AnalogDrive={steering:0,pedal:0,boost:false,handbrake:false}
  constructor(readonly route:Route,private side:1|-1) {
    const n=Math.ceil(route.length/step)
    this.speeds=new Float32Array(n+1)
    for(let i=n-1;i>=0;i--){
      const d=i*step
      const a=tangent(route,d-3.7,3.24),b=tangent(route,d+3.7,3.24)
      const curvature=Math.abs(angle(b-a))/7.4
      const p=pointAt(route,d)
      const limit=route.lap?22.8:p.expressLane?16.6:p.absolute&&p.kind==='motorway'?24.44:p.kind==='primary'&&p.width>8?17.3:p.kind==='trunk'?15.4:p.kind==='primary'&&p.width>=6.1?13.36:p.width<6.2?8.4:12.84
      const desired=Math.max(2.72,Math.min(limit,Math.sqrt(5.4/Math.max(.0001,curvature)),.86/Math.max(.0001,curvature)))
      this.speeds[i]=Math.min(desired,Math.sqrt(this.speeds[i+1]**2+step*9.7))
    }
  }
  get cursor(){return this.s}
  get progress(){return this.s/this.route.length}
  drive(d:Driver,dt:number) {
    const {route}=this
    if(d.recovering||d.speed< -1)return
    const match=locate(route,d,this.s)
    const at=match.s
    if(match.offset>Math.max(11,pointAt(route,at).width*.75) || Math.abs(at-this.s)>25)return
    this.s=at
    if(at>this.behind+.6){this.behind=at;this.stalled=0}
    else this.stalled+=Math.max(0,Math.min(dt,.05))
    if(this.stalled>2.9)return
    const speed=Math.max(0,d.speed)
    const look=clamp(2.35+speed*.424,2.73,10.6)
    const target=pointAt(route,at+look)
    const facing=tangent(route,target.s,1.64)
    const lane=route.lap||target.absolute?0:target.expressLane?-this.side*1.72:target.width>=8 ? -this.side*Math.min(1.76,target.width*.18) :
      target.kind==='primary'&&target.width>=6.1 ? -this.side*target.width*.166:0
    const x=target.x+lane*Math.cos(facing)-d.x,z=target.z+lane*Math.sin(facing)-d.z
    const error=angle(Math.atan2(x,-z)-d.heading)
    const tune=garage[d.model??'gt']
    const radius=Math.max(1.8,Math.hypot(x,z))
    const yawGain=tune.yaw/(3.5+speed)/(1+.033*speed)
    this.input.steering=clamp(2*Math.sin(clamp(error,-1.57,1.57))/(radius*yawGain),-1,1)
    const left=route.length-at
    const pick=Math.min(this.speeds.length-2,Math.floor((at+.09*speed)/step))
    const limit=this.speeds[pick]
    const braking=Math.sqrt(7.8*Math.max(0,left-1.92))
    const desired=Math.min(limit,braking,Math.max(2.35,limit*(1.26-Math.abs(error)*.8)))
    this.input.boost=desired>15
    this.input.pedal=clamp((desired-speed)*.332,-.72,.647)
    if(left<2.3){
      this.input.pedal=0
      this.input.handbrake=true
    }
    return this.input
  }
}

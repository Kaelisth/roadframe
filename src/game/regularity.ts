import { pointAt } from './itinerary'
import type { Route,RoutePoint } from './roadGraph'

/** The clock stops when the front of the timing region is reached.
 * Both the gold ghost and the regularity schedule use the same radius
 * as the gate detector. */
export function gateRadius(gate:RoutePoint,controlled:boolean) {
  return controlled?Math.max(4.1,gate.width*.59):Math.max(7.25,gate.width*.54+2)
}

const clip=(x:number)=>Math.min(1,Math.max(0,x))
export const allowance=.6

/** Time-speed-distance rally. Absolute deadlines discourage sprinting to
 * regain an early lead. Early and late arrivals cost exactly the same. */
export class Schedule {
  readonly splits:number[]
  readonly target:number
  private readonly speed:Float32Array
  private readonly time:Float64Array
  private readonly ds:number
  private readonly end:number
  constructor(route:Route,checks:readonly RoutePoint[]) {
    const positions=checks.map(c=>Math.max(0,c.s-gateRadius(c,!!route.controls)))
    this.end=Math.max(.01,positions.at(-1)??route.length)
    const count=Math.max(2,Math.ceil(this.end/2.5))
    const v=this.speed=new Float32Array(count+1)
    const time=this.time=new Float64Array(count+1)
    const ds=this.ds=Math.max(.001,this.end/count)
    // Different cruising speeds from control to control. Reduce the pace
    // on narrow streets and bends and reserve time to accelerate and brake.
    const pace=[43,54,36,48,40]
    let control=0
    for(let i=1;i<=count;i++){
      const s=i*ds
      while(control+1<positions.length && s>positions[control])control++
      const a=pointAt(route,s-8),p=pointAt(route,s),b=pointAt(route,s+8)
      const x=p.x-a.x,z=p.z-a.z,u=b.x-p.x,w=b.z-p.z
      const turn=Math.abs(Math.atan2(x*w-z*u,x*u+z*w))
      const curve=Math.sqrt(33/Math.max(.005,turn))
      const width=p.width<5.7?8.4:p.width<7?13.5:17
      v[i]=Math.min(pace[control%pace.length]/3.6,width,curve,Math.sqrt(v[i-1]**2+ds*6))
    }
    for(let i=count-1;i>0;i--) v[i]=Math.min(v[i],Math.sqrt(v[i+1]**2+ds*8.2))
    for(let i=1;i<=count;i++)time[i]=time[i-1]+2*ds/(v[i-1]+v[i])
    this.target=time[count]
    this.splits=positions.map(s=>this.at(s))
  }
  at(s:number){
    const i=clip(s/this.end)*(this.time.length-1)
    const j=Math.min(Math.floor(i),this.time.length-2)
    // Uniform acceleration between stations. Invert the trapezoid in a
    // numerically stable form, including the standing start at v = 0.
    const u=this.speed[j],v=this.speed[j+1],q=i-j
    const rate=Math.sqrt(Math.max(0,u*u+(v*v-u*u)*q))
    return this.time[j]+2*this.ds*q/Math.max(.001,u+rate)
  }
  read(s:number,elapsed:number) {
    const diff=elapsed-this.at(s)
    const i=Math.max(0,Math.min(this.speed.length-1,Math.round((s+6)/this.ds)))
    const desired=this.speed[i]
    // Catch up gradually. Never recommend a high speed in a hairpin.
    const corrected=desired+Math.max(-desired*.73,Math.min(desired*.22,diff*1.55))
    return {diff,kmh:Math.round(corrected*3.6)}
  }
  score(times:readonly number[]){
    let sum=0
    for(let i=0;i<times.length;i++){
      const error=Math.max(0,Math.abs(times[i]-this.splits[i])-allowance)
      sum+=1000/(1+.18*error*error)
    }
    return times.length===0?0:Math.max(1,Math.round(sum/times.length))
  }
}

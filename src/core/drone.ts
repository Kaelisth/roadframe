import {Vector3, type PerspectiveCamera} from 'three'
import type {Airspace} from '../map/airspace'

const deg=Math.PI/180
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x))
const bearing=(x:number)=>((x%360)+360)%360
const slew=(a:number,b:number,max:number)=>a+clamp(b-a,-max,max)
const clearance=6

export const flightLimits={distance:[14,316,1],rise:[-88,32,.5],shift:[0,360,.5]} as const
export type Axis=keyof typeof flightLimits
export const flightKeys=['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowLeft','ArrowRight','ArrowUp','ArrowDown',
  'ShiftLeft','ShiftRight'] as const

/** A local free camera. It carries no renderer, microphone, camera feed or
 * remote imagery. Sensor heights are relative to the place of take-off.
 * One camera drives both normal-quality preview and full-resolution prints. */
export class Flight {
  readonly point=new Vector3()
  readonly held=new Set<string>()
  private readonly velocity=new Vector3()
  private readonly at=new Vector3()
  private groundSpeed=0
  private desired=137
  private pitch=-27
  private azimuth=0
  private index=0
  private auto=false
  private focusCar=false
  private moving=0
  private slide=0
  private lift=0
  private orbitRadius=0
  private blocked=false
  private ceiling=0
  private lineOfSight=0
  private scan=0
  paused=false

  constructor(public chart:Pick<Airspace,'floor'|'range'>,private heading:number,private station?:{x:number;z:number}){
    this.reset(0)
  }

  get orbiting(){return this.auto}
  get tracking(){return this.focusCar}
  get altitude(){return this.point.y}
  get aim(){return this.pitch}
  get yaw(){return this.azimuth}
  get range(){return Math.hypot(this.point.x,this.point.z)}
  get speed(){return this.groundSpeed}
  get guarded(){return this.blocked||this.ceiling>this.desired+.4}
  get limited(){return this.range>this.chart.range-1}
  get angle(){return this.azimuth*deg}
  get inclination(){return this.pitch*deg}

  dial(k:Axis){return k==='distance'?this.desired:k==='shift'?this.azimuth:this.pitch}

  set(k:Axis,value:number){
    if(!Number.isFinite(value))return
    const [low,high]=flightLimits[k]
    const v=clamp(value,low,high)
    if(k==='distance')this.desired=v
    else {
      this.focusCar=this.auto=false
      if(k==='shift')this.azimuth=bearing(v)
      else this.pitch=v
    }
  }

  turn(yaw:number,pitch:number){
    this.azimuth=bearing(this.azimuth+yaw)
    this.set('rise',this.pitch+pitch)
  }

  /** For each generic bearing, probe alternative positions around the car.
   * This avoids starting inside a nearby skyscraper or under a ridge.
   * The three station compositions are referenced to its surveyed origin. */
  reset(index=this.index){
    this.index=index%3
    this.stop()
    this.auto=this.focusCar=false
    const r=this.chart.range
    const views=[
      [-42,143,180,136,56,39,54],
      [-4,242,110,-101,53,-419,43],
      [26,92,52,-13,12,-24,64],
    ]
    if(this.station && Math.hypot(this.station.x,this.station.z)<58){
      const [x,y,z,a,b,c,fov]=views[this.index]
      const px=x+this.station.x,pz=z+this.station.z
      const floor=this.chart.floor(px,pz)
      if(y>floor+clearance&&Math.hypot(px,pz)<r){
        this.point.set(px,y,pz)
        this.desired=y
        this.azimuth=bearing(Math.atan2(a-x,z-c)/deg)
        this.pitch=Math.atan2(b-y,Math.hypot(a-x,c-z))/deg
        return fov
      }
    }
    const d=Math.min(r*.79,[168,226,48][this.index])
    const h=[127,222,173][this.index]
    const yaw=this.heading+[.45,-1.62,1.31][this.index]
    let best=Infinity
    for(let k=0;k<20;k++){
      const t=yaw+(k%2===0?-1:1)*Math.ceil(k/2)*Math.PI/10
      const x=-Math.sin(t)*d,z=Math.cos(t)*d
      const floor=this.chart.floor(x,z)
      const height=Math.min(316,Math.max(h,floor+29))
      let risk=k+1.3*(height-h)+1e4*Math.max(0,floor+clearance-height)
      for(let j=2;j<=15;j++)
        risk+=Math.max(0,this.chart.floor(x*j/16,z*j/16)+4-height*j/16)*.35
      if(risk<best){
        best=risk
        this.point.set(x,height,z)
        this.desired=height
      }
      if(best===0)break
    }
    this.aimAtCar()
    this.pitch+=[10,17,5][this.index]
    return [54,47,49][this.index]
  }
  next(){return this.reset(this.index+1)}

  // An archive or network tile may arrive after takeoff. Keep the shot,
  // except if a newly surveyed tower would envelop the current eye.
  survey(chart:Pick<Airspace,'floor'|'range'>){
    this.chart=chart
    const p=this.point,need=chart.floor(p.x,p.z)+clearance
    if(need>316){
      this.reset()
    }else if(p.y<need){
      p.y=need
      if(this.focusCar)this.aimAtCar()
    }
  }

  private aimAtCar(){
    if(this.range>.35)this.azimuth=bearing(Math.atan2(-this.point.x,this.point.z)/deg)
    this.pitch=clamp(Math.atan2(.9-this.point.y,this.range)/deg,-88,32)
  }
  target(){
    this.focusCar=!this.focusCar
    this.auto=false
    if(this.focusCar)this.aimAtCar()
  }
  circle(){
    this.auto=!this.auto
    this.focusCar=this.auto
    if(this.auto){
      this.stop()
      this.orbitRadius=Math.max(18,this.range)
      this.aimAtCar()
    }
  }

  stick(right:number,ahead:number){
    this.moving=clamp(ahead,-1,1)
    this.slide=clamp(right,-1,1)
  }
  vertical(n:number){this.lift=clamp(n,-1,1)}
  stop(){
    this.held.clear()
    this.slide=this.moving=this.lift=0
    this.groundSpeed=0
    this.velocity.set(0,0,0)
    this.blocked=false
    this.scan=this.ceiling=this.lineOfSight=0
  }

  step(dt:number){
    if(this.paused || !Number.isFinite(dt)||dt<=0)return
    const span=Math.min(.1,dt)
    // Do not skip over a thin facade when returning from a background tab.
    const count=Math.ceil(span*60)
    for(let j=0;j<count;j++)this.advance(span/count)
  }

  /** Leave the subject in view, including the stretch AHEAD of an orbit.
   * Work backwards from the line between the subject and eye. A 40 m
   * building halfway along it needs roughly twice that camera height.
   * Ignore the first few metres of the vehicle's own street canyon. */
  private sight(x:number,z:number){
    const length=Math.hypot(x,z)
    if(length<22)return 0
    const count=Math.min(86,Math.ceil(length/3.1))
    let top=0
    for(let i=Math.max(Math.ceil(count*.18),Math.ceil(15*count/length));i<=count;i++){
      const t=i/count
      const floor=this.chart.floor(x*t,z*t)
      if(floor>3)top=Math.max(top,(floor+5)/t)
    }
    return top
  }

  private lookout(x:number,z:number,vx:number,vz:number){
    let needed=this.sight(x,z)
    if(this.auto){
      const rate=Math.min(.154,34/this.orbitRadius)
      for(let j=1;j<=6;j++){
        const seconds=.51*j,s=Math.sin(rate*seconds),c=Math.cos(rate*seconds)
        needed=Math.max(needed,this.sight(x*c+z*s,z*c-x*s)-6*seconds)
      }
    }else if(Math.abs(vx)+Math.abs(vz)>.6){
      needed=Math.max(needed,this.sight(x+vx*.82,z+vz*.82)-8)
    }
    return Math.min(316,needed)
  }

  private advance(dt:number){
    const q=(k:string)=>Number(this.held.has(k))
    const turn=q('ArrowRight')-q('ArrowLeft')
    const tilt=q('ArrowUp')-q('ArrowDown')
    if(turn||tilt)this.turn(49*dt*turn,33*dt*tilt)
    const f=clamp(q('KeyW')-q('KeyS')+this.moving,-1,1)
    const r=clamp(q('KeyD')-q('KeyA')+this.slide,-1,1)
    if(f||r)this.auto=false
    const z=clamp(q('KeyE')-q('KeyQ')+this.lift,-1,1)
    const fast=!!(q('ShiftLeft')||q('ShiftRight'))
    if(z)this.set('distance',this.desired+z*(fast?73:38)*dt)
    const p=this.point,v=this.velocity
    const s=Math.sin(this.angle),c=Math.cos(this.angle)
    const speed=(fast?74:32)/Math.max(1,Math.hypot(f,r))
    let vx=(f*s+r*c)*speed,vz=(r*s-f*c)*speed
    if(this.auto){
      const rate=Math.min(34,this.orbitRadius*.154)
      const chase=clamp((this.range-this.orbitRadius)*2,-16,16)
      vx=c*rate+s*chase;vz=s*rate-c*chase
    }
    const gain=1-Math.exp(-(vx||vz?5.4:9.3)*dt)
    v.x+=(vx-v.x)*gain;v.z+=(vz-v.z)*gain
    let x=p.x+dt*v.x,b=p.z+dt*v.z
    const d=Math.hypot(x,b)
    if(d>this.chart.range){
      const scale=this.chart.range/d
      x*=scale;b*=scale
    }
    // A look-ahead ramp gives the drone time to gain height. If that
    // is impossible, brake at the facade instead of teleporting upwards.
    const floor=this.chart.floor(x,b)+clearance
    let warning=floor
    if(v.x*v.x+v.z*v.z>.32**2){
      for(let j=1;j<=16;j++){
        const time=j*.101
        const tx=x+v.x*time,tz=b+v.z*time
        if(tx*tx+tz*tz>this.chart.range**2)break
        const h=this.chart.floor(tx,tz)+clearance
        warning=Math.max(warning,h-7*time)
      }
    }
    this.ceiling=Math.max(warning,this.ceiling-42*dt)
    // Only the line-of-sight estimate runs at 15 Hz. The safety and
    // immediate roof checks above still run on every 1/60 s substep.
    this.scan-=dt
    if(!this.focusCar)this.lineOfSight=this.scan=0
    else if(this.scan<=1e-6){
      this.lineOfSight=Math.max(this.lookout(x,b,v.x,v.z),this.lineOfSight-13/15)
      this.scan=1/15
    }
    const target=clamp(Math.max(this.desired,this.ceiling,this.lineOfSight),14,316)
    const rise=slew(0,(target-p.y)*3.25,fast?81:56)
    const y=slew(p.y,target,Math.abs(rise)*dt)
    this.blocked=floor>y+.001
    this.groundSpeed=this.blocked?0:Math.hypot(p.x-x,p.z-b)/dt
    if(this.blocked){
      v.x*=.78;v.z*=.78
      p.y=Math.max(y,this.chart.floor(p.x,p.z)+clearance)
    }else p.set(x,y,b)
    if(this.focusCar)this.aimAtCar()
  }

  compose(camera:PerspectiveCamera,car:Vector3){
    camera.position.copy(car).add(this.point)
    const ct=Math.cos(this.inclination)
    this.at.set(Math.sin(this.angle)*ct,Math.sin(this.inclination),-Math.cos(this.angle)*ct)
    const focus=Math.max(5,-this.at.dot(this.point))
    camera.lookAt(this.at.add(camera.position))
    return focus
  }
}
